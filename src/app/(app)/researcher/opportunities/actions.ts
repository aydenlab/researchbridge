"use server";

import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  applications,
  db,
  notifications,
  opportunities,
  opportunityCriteria,
  opportunityDurations,
  opportunityFields,
  opportunityQuestions,
  opportunityResearchMaterials,
  opportunitySkills,
  researcherProfiles,
  researchFields,
} from "@/db";
import {
  isVerifiedResearcher,
  requireResearcher,
  requireManagedOpportunity,
  UNVERIFIED_RESEARCHER_MESSAGE,
} from "@/lib/auth/permissions";
import { checkboxValue, formList, formValues, optionalText, parseForm, toActionError } from "@/lib/action-utils";
import type { ResubmitResult } from "@/lib/action-utils";
import type { ActionResult } from "@/lib/errors";
import { criteriaFromWeights, readWeights } from "@/lib/criteria/from-weights";
import {
  buildFutureOpportunity,
  FUTURE_DURATION_TEXT,
  FUTURE_DURATIONS,
  FUTURE_MAX_AREAS,
  FUTURE_WEIGHTS,
} from "@/lib/future-opportunity";
import { recordAudit, recordEvent } from "@/lib/events";
import { deadlinePassed, slugify } from "@/lib/format";
import { notifyPositionClosed } from "@/lib/notifications/position-closed";
import { PROJECT_OUTCOME_LABELS } from "@/lib/labels";
import { log } from "@/lib/log";
import { isEnabled } from "@/lib/flags";

import { queueOpportunityRegrade } from "@/lib/evidence/queue";
import { activeFutureOpportunity } from "@/lib/queries/researcher";
import { ensureResearchField, ensureSkill, loadInstitution } from "@/lib/queries/taxonomy";
import { institutionGradeScale, minimumGradeConfig } from "@/lib/gpa";
import {
  DEFAULT_PAPER_PROMPT,
  futureOpportunitySchema,
  logisticsStepSchema,
  OTHER_CHOICE,
  paperStepSchema,
  projectStepSchema,
  roleStepSchema,
  simpleOpportunitySchema,
  videoStepSchema,
  type VideoRequestInput,
} from "@/lib/validation/opportunity";
import { VIDEO_PROMPT_SUGGESTIONS } from "@/lib/video-links";

const TOTAL_STEPS = 9;

async function uniqueSlug(title: string, opportunityId: string): Promise<string> {
  const base = slugify(title) || "research-position";
  let candidate = base;
  let counter = 1;
  while (true) {
    const rows = await db
      .select({ id: opportunities.id })
      .from(opportunities)
      .where(eq(opportunities.slug, candidate))
      .limit(1);
    if (!rows[0] || rows[0].id === opportunityId) return candidate;
    counter += 1;
    candidate = `${base}-${counter}`;
  }
}

/** Questions that are written by their own wizard step rather than the open question list. */
const STEP_OWNED_QUESTIONS = ["paper_response", "video_response"] as const;

/**
 * Records whether a position asks for a video and what it should cover.
 *
 * The opportunity columns say whether the request is live; the question row is
 * what a student's answer hangs off. Switching the request off leaves that row
 * in place, because deleting it would cascade away videos students already
 * sent, and turning it back on picks the same row up again.
 */
async function applyVideoRequest(opportunityId: string, input: VideoRequestInput) {
  const prompt = input.videoPrompt ?? VIDEO_PROMPT_SUGGESTIONS[0];
  await db.transaction(async (tx) => {
    await tx
      .update(opportunities)
      .set({
        videoResponseEnabled: input.videoResponseEnabled,
        // Kept while switched off so turning it back on restores what was written.
        ...(input.videoResponseEnabled ? { videoPrompt: prompt, videoMaxSeconds: input.videoMaxSeconds } : {}),
        updatedAt: new Date(),
      })
      .where(eq(opportunities.id, opportunityId));

    if (!input.videoResponseEnabled) return;

    const [existing] = await tx
      .select({ id: opportunityQuestions.id })
      .from(opportunityQuestions)
      .where(and(eq(opportunityQuestions.opportunityId, opportunityId), eq(opportunityQuestions.type, "video_response")))
      .limit(1);

    const values = {
      prompt,
      helpText: null,
      required: input.videoRequired,
      config: { maxSeconds: input.videoMaxSeconds },
    };

    if (existing) {
      await tx.update(opportunityQuestions).set(values).where(eq(opportunityQuestions.id, existing.id));
      return;
    }

    const [{ count }] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(opportunityQuestions)
      .where(eq(opportunityQuestions.opportunityId, opportunityId));
    await tx.insert(opportunityQuestions).values({
      opportunityId,
      type: "video_response",
      sortOrder: count,
      ...values,
    });
  });
}

/**
 * The one-page posting form. It writes a complete listing and publishes in the
 * same breath, because the whole point of the short form is that there is no
 * draft to come back to. Everything the old publish gate insisted on is asked
 * for up front, so this cannot produce a listing that gate would have refused.
 *
 * An account still awaiting verification can post; the listing queues for a
 * reviewer instead of going live. That is the same bargain the pending page
 * offers, and it is the only path to a first listing now that the step-by-step
 * draft is gone.
 */
export async function createSimpleOpportunityAction(
  _prev: ResubmitResult | null,
  formData: FormData,
): Promise<ResubmitResult> {
  const parsed = parseForm(simpleOpportunitySchema, formData);
  // A refusal has to carry the submission back with it: React empties the form
  // the moment this returns, and this one is long enough that losing it would
  // be worse than the mistake being reported.
  if (!parsed.ok) return { ...parsed.result, values: formValues(formData) };

  const user = await requireResearcher();

  let slug = "";

  try {
    const data = parsed.data;
    const candidate = await uniqueSlug(data.title, "");
    const reviewRequired = (await isEnabled("OPPORTUNITY_REVIEW_REQUIRED")) || !isVerifiedResearcher(user);
    const status = reviewRequired ? "pending_review" : "published";
    const now = new Date();

    const skillNames = [...new Set([...formList(formData, "skillName"), ...formList(formData, "otherSkillName")])]
      .map((name) => name.trim())
      .filter(Boolean)
      .slice(0, 20);

    const outcomes = formList(formData, "outcomes")
      .map((value) => PROJECT_OUTCOME_LABELS[value])
      .filter(Boolean);

    // "Other" names a field the taxonomy does not have yet. Creating it here is
    // the same route a student's own interest takes, so the field is real from
    // this point on and this listing can be matched and filtered like any other.
    const researchFieldId =
      data.researchFieldId === OTHER_CHOICE && data.otherResearchField
        ? await ensureResearchField(data.otherResearchField)
        : data.researchFieldId;

    const [field] = await db
      .select({ name: researchFields.name, slug: researchFields.slug })
      .from(researchFields)
      .where(eq(researchFields.id, researchFieldId))
      .limit(1);

    const [row] = await db
      .insert(opportunities)
      .values({
        institutionId: user.institutionId ?? null,
        researcherId: user.id,
        title: data.title,
        slug: candidate,
        summary: data.summary ?? "",
        expectedOutputs: outcomes.length > 0 ? outcomes.join(", ") : null,
        department: data.department,
        numberOfOpenings: 1,
        deadline: data.deadline,
        // A length outside the five matchable ones. It shows on the listing
        // beside them rather than replacing them.
        duration: data.otherDuration,
        locationMode: data.locationMode,
        compensationType: data.compensation,
        academicCreditAvailable: data.academicCreditAvailable,
        beginnerFriendly: data.beginnerFriendly,
        priorResearchRequired: data.priorResearchRequired,
        status,
        publishedAt: status === "published" ? now : null,
        draftStep: TOTAL_STEPS,
      })
      .returning({ id: opportunities.id, slug: opportunities.slug });

    slug = row.slug;

    const criteria = criteriaFromWeights({
      weights: readWeights(formData),
      field: field ?? null,
      skillNames,
      priorResearchRequired: data.priorResearchRequired,
    });

    await db.transaction(async (tx) => {
      if (data.preferredDurations.length > 0) {
        await tx
          .insert(opportunityDurations)
          .values(data.preferredDurations.map((duration) => ({ opportunityId: row.id, duration })));
      }
      await tx.insert(opportunityFields).values({ opportunityId: row.id, researchFieldId });
      if (criteria.length > 0) {
        await tx.insert(opportunityCriteria).values(criteria.map((criterion) => ({ ...criterion, opportunityId: row.id })));
      }
    });

    for (const name of skillNames) {
      const skillId = await ensureSkill(name);
      await db
        .insert(opportunitySkills)
        .values({ opportunityId: row.id, skillId, requirementLevel: "preferred" })
        .onConflictDoNothing();
    }

    if (data.videoResponseEnabled && (await isEnabled("VIDEO_RESPONSES_ENABLED"))) {
      await applyVideoRequest(row.id, data);
    }

    await recordEvent({
      name: "opportunity_created",
      userId: user.id,
      institutionId: user.institutionId,
      subjectType: "opportunity",
      subjectId: row.id,
    });
    if (status === "published") {
      await recordEvent({
        name: "opportunity_published",
        userId: user.id,
        institutionId: user.institutionId,
        subjectType: "opportunity",
        subjectId: row.id,
      });
    }
    await recordAudit({
      actorId: user.id,
      action: status === "published" ? "opportunity_published" : "opportunity_queued",
      subjectType: "opportunity",
      subjectId: row.id,
    });

    revalidatePath("/opportunities");
    revalidatePath("/researcher/opportunities");
    log.info("opportunity_posted_simple", { opportunityId: row.id, status });
  } catch (error) {
    return { ...toActionError(error, "create_simple_opportunity_failed"), values: formValues(formData) };
  }

  redirect(`/opportunities/${slug}`);
}

/**
 * Creates a Future Research Opportunity for a researcher with no defined
 * project. The listing is written from their profile, so all they confirm is
 * the research areas to be matched on. It goes live, or into review, the same
 * way the one-page form does, and from then on it is an ordinary posting:
 * matched, applied to, reviewed, and messaged like any other.
 *
 * One live future posting per researcher. A second submit, a double click, or
 * a stale tab lands on the one that already exists rather than duplicating it.
 */
export async function createFutureOpportunityAction(
  _prev: ResubmitResult | null,
  formData: FormData,
): Promise<ResubmitResult> {
  const parsed = parseForm(futureOpportunitySchema, formData);
  if (!parsed.ok) return { ...parsed.result, values: formValues(formData) };

  const user = await requireResearcher();

  let slug = "";

  try {
    const existing = await activeFutureOpportunity(user.id);
    if (existing) {
      slug = existing.slug;
    } else {
      const data = parsed.data;

      const fieldIds = [...data.researchFieldIds];
      if (data.researchAreaOtherSelected && data.researchAreaOther) {
        fieldIds.push(await ensureResearchField(data.researchAreaOther));
      }
      const uniqueFieldIds = [...new Set(fieldIds)].slice(0, FUTURE_MAX_AREAS);

      const [profile] = await db
        .select({
          firstName: researcherProfiles.firstName,
          lastName: researcherProfiles.lastName,
          title: researcherProfiles.title,
          labName: researcherProfiles.labName,
          biography: researcherProfiles.biography,
          recruitingNeeds: researcherProfiles.recruitingNeeds,
        })
        .from(researcherProfiles)
        .where(eq(researcherProfiles.userId, user.id))
        .limit(1);

      const fields =
        uniqueFieldIds.length > 0
          ? await db
              .select({ id: researchFields.id, name: researchFields.name, slug: researchFields.slug })
              .from(researchFields)
              .where(inArray(researchFields.id, uniqueFieldIds))
          : [];
      if (fields.length === 0) {
        return {
          ok: false,
          error: "Choose at least one research area so students in it can be matched to you.",
          fieldErrors: { researchFieldIds: ["Choose at least one research area."] },
          values: formValues(formData),
        };
      }
      // Keep the order the researcher sees on their profile rather than the database's.
      const ordered = uniqueFieldIds
        .map((id) => fields.find((field) => field.id === id))
        .filter((field): field is (typeof fields)[number] => Boolean(field));

      const content = buildFutureOpportunity({
        researcherName: profile ? `${profile.firstName} ${profile.lastName}`.trim() : (user.displayName ?? ""),
        researcherTitle: profile?.title ?? null,
        department: data.department,
        labName: profile?.labName ?? null,
        areaNames: ordered.map((field) => field.name),
        biography: profile?.biography ?? null,
        recruitingNeeds: profile?.recruitingNeeds ?? null,
        note: data.note,
      });

      const candidate = await uniqueSlug(content.title, "");
      const reviewRequired = (await isEnabled("OPPORTUNITY_REVIEW_REQUIRED")) || !isVerifiedResearcher(user);
      const status = reviewRequired ? "pending_review" : "published";
      const now = new Date();

      const criteria = criteriaFromWeights({
        weights: FUTURE_WEIGHTS,
        fields: ordered.map((field) => ({ name: field.name, slug: field.slug })),
        skillNames: [],
        priorResearchRequired: false,
      });

      const row = await db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(opportunities)
          .values({
            institutionId: user.institutionId ?? null,
            researcherId: user.id,
            title: content.title,
            slug: candidate,
            summary: content.summary,
            description: content.description,
            department: data.department,
            labName: profile?.labName ?? null,
            numberOfOpenings: 1,
            // No deadline: it stays open until the researcher closes it.
            deadline: null,
            duration: FUTURE_DURATION_TEXT,
            // Hybrid and an unclassified arrangement keep location and pay out
            // of matching, since neither is decided yet.
            locationMode: "hybrid",
            compensationType: "other",
            compensationDetails: "To be agreed with the researcher if an opportunity comes up.",
            futureOpportunity: true,
            status,
            publishedAt: status === "published" ? now : null,
            draftStep: TOTAL_STEPS,
          })
          .returning({ id: opportunities.id, slug: opportunities.slug });

        await tx
          .insert(opportunityDurations)
          .values(FUTURE_DURATIONS.map((duration) => ({ opportunityId: inserted.id, duration })));
        await tx
          .insert(opportunityFields)
          .values(ordered.map((field) => ({ opportunityId: inserted.id, researchFieldId: field.id })));
        if (criteria.length > 0) {
          await tx
            .insert(opportunityCriteria)
            .values(criteria.map((criterion) => ({ ...criterion, opportunityId: inserted.id })));
        }
        return inserted;
      });

      slug = row.slug;

      await recordEvent({
        name: "opportunity_created",
        userId: user.id,
        institutionId: user.institutionId,
        subjectType: "opportunity",
        subjectId: row.id,
        properties: { futureOpportunity: true },
      });
      if (status === "published") {
        await recordEvent({
          name: "opportunity_published",
          userId: user.id,
          institutionId: user.institutionId,
          subjectType: "opportunity",
          subjectId: row.id,
          properties: { futureOpportunity: true },
        });
      }
      await recordAudit({
        actorId: user.id,
        action: status === "published" ? "opportunity_published" : "opportunity_queued",
        subjectType: "opportunity",
        subjectId: row.id,
      });

      revalidatePath("/opportunities");
      revalidatePath("/researcher/opportunities");
      log.info("future_opportunity_posted", { opportunityId: row.id, status });
    }
  } catch (error) {
    return { ...toActionError(error, "create_future_opportunity_failed"), values: formValues(formData) };
  }

  redirect(`/opportunities/${slug}`);
}

async function advance(opportunityId: string, step: number) {
  const next = Math.min(step + 1, TOTAL_STEPS);
  await db
    .update(opportunities)
    .set({ draftStep: sql`greatest(${opportunities.draftStep}, ${next})`, updatedAt: new Date() })
    .where(eq(opportunities.id, opportunityId));
  return next;
}

export async function saveProjectStepAction(_prev: ActionResult | null, formData: FormData) {
  const opportunityId = String(formData.get("opportunityId") ?? "");
  const parsed = parseForm(projectStepSchema, formData);
  if (!parsed.ok) return parsed.result;

  try {
    const { opportunity } = await requireManagedOpportunity(opportunityId);
    const slug = await uniqueSlug(parsed.data.title, opportunityId);

    await db
      .update(opportunities)
      .set({
        title: parsed.data.title,
        slug,
        summary: parsed.data.summary ?? "",
        description: parsed.data.description,
        projectGoals: parsed.data.projectGoals,
        department: parsed.data.department,
        labName: parsed.data.labName,
        updatedAt: new Date(),
      })
      .where(eq(opportunities.id, opportunity.id));

    await db.delete(opportunityFields).where(eq(opportunityFields.opportunityId, opportunity.id));
    await db
      .insert(opportunityFields)
      .values(parsed.data.researchFieldIds.map((researchFieldId) => ({ opportunityId: opportunity.id, researchFieldId })));

    await advance(opportunity.id, 1);
  } catch (error) {
    return toActionError(error, "save_project_step_failed");
  }

  redirect(`/researcher/opportunities/${opportunityId}/edit?step=2`);
}

export async function saveRoleStepAction(_prev: ActionResult | null, formData: FormData) {
  const opportunityId = String(formData.get("opportunityId") ?? "");
  const parsed = parseForm(roleStepSchema, formData);
  if (!parsed.ok) return parsed.result;

  try {
    const { opportunity } = await requireManagedOpportunity(opportunityId);
    await db
      .update(opportunities)
      .set({
        responsibilities: parsed.data.responsibilities,
        techniques: parsed.data.techniques,
        expectedOutputs: parsed.data.expectedOutputs,
        learningOpportunities: parsed.data.learningOpportunities,
        updatedAt: new Date(),
      })
      .where(eq(opportunities.id, opportunity.id));
    await advance(opportunity.id, 2);
  } catch (error) {
    return toActionError(error, "save_role_step_failed");
  }

  redirect(`/researcher/opportunities/${opportunityId}/edit?step=3`);
}

export async function saveLogisticsStepAction(_prev: ActionResult | null, formData: FormData) {
  const opportunityId = String(formData.get("opportunityId") ?? "");
  const parsed = parseForm(logisticsStepSchema, formData);
  if (!parsed.ok) return parsed.result;

  try {
    const { opportunity } = await requireManagedOpportunity(opportunityId);
    if (!parsed.data.deadline && !opportunity.futureOpportunity) {
      return {
        ok: false as const,
        error: "Some fields need attention before this can be saved.",
        fieldErrors: { deadline: ["Application deadline is required."] },
      };
    }
    await db
      .update(opportunities)
      .set({
        numberOfOpenings: parsed.data.numberOfOpenings,
        startDate: parsed.data.startDate,
        duration: parsed.data.duration,
        hoursPerWeekMin: parsed.data.hoursPerWeekMin,
        hoursPerWeekMax: parsed.data.hoursPerWeekMax,
        deadline: parsed.data.deadline,
        locationMode: parsed.data.locationMode,
        location: parsed.data.location,
        compensationType: parsed.data.compensationType,
        compensationDetails: parsed.data.compensationDetails,
        academicCreditAvailable: parsed.data.academicCreditAvailable,
        beginnerFriendly: parsed.data.beginnerFriendly,
        priorResearchRequired: parsed.data.priorResearchRequired,
        updatedAt: new Date(),
      })
      .where(eq(opportunities.id, opportunity.id));

    await db.transaction(async (tx) => {
      await tx.delete(opportunityDurations).where(eq(opportunityDurations.opportunityId, opportunity.id));
      if (parsed.data.preferredDurations.length > 0) {
        await tx
          .insert(opportunityDurations)
          .values(parsed.data.preferredDurations.map((duration) => ({ opportunityId: opportunity.id, duration })));
      }
    });

    await advance(opportunity.id, 3);
  } catch (error) {
    return toActionError(error, "save_logistics_step_failed");
  }

  redirect(`/researcher/opportunities/${opportunityId}/edit?step=4`);
}

export async function saveCriteriaStepAction(_prev: ActionResult | null, formData: FormData) {
  const opportunityId = String(formData.get("opportunityId") ?? "");

  try {
    const { opportunity } = await requireManagedOpportunity(opportunityId);
    // A minimum grade is typed on the posting university's own scale.
    const gradeScale = institutionGradeScale(
      opportunity.institutionId ? await loadInstitution(opportunity.institutionId) : null,
    );

    const types = formData.getAll("criterionType").map(String);
    const labels = formData.getAll("criterionLabel").map(String);
    const descriptions = formData.getAll("criterionDescription").map(String);
    const importances = formData.getAll("criterionImportance").map(String);
    const configValues = formData.getAll("criterionConfig").map(String);

    const rows: (typeof opportunityCriteria.$inferInsert)[] = [];

    for (let index = 0; index < labels.length; index += 1) {
      const label = labels[index]?.trim();
      if (!label) continue;
      const type = types[index] as (typeof opportunityCriteria.$inferInsert)["type"];
      const importance = (importances[index] ?? "medium") as "required" | "high" | "medium" | "low";
      const raw = configValues[index]?.trim() ?? "";

      let config: Record<string, unknown> = {};
      if (type === "availability") {
        const hours = Number.parseInt(raw, 10);
        config = Number.isFinite(hours) ? { minHoursPerWeek: hours } : {};
      } else if (type === "coursework") {
        config = { courseCodes: raw.split(",").map((value) => value.trim().toUpperCase()).filter(Boolean) };
      } else if (type === "program") {
        config = { programs: raw.split(",").map((value) => value.trim()).filter(Boolean) };
      } else if (type === "year_level") {
        const minYear = Number.parseInt(raw, 10);
        config = Number.isFinite(minYear) ? { minYear } : {};
      } else if (type === "skill") {
        const name = raw || label;
        config = { skillSlug: slugify(name), skillName: name };
        await ensureSkill(name);
      } else if (type === "research_interest") {
        config = { fieldSlugs: raw.split(",").map((value) => slugify(value)).filter(Boolean) };
      } else if (type === "prior_research") {
        const minimum = Number.parseInt(raw, 10);
        config = { minExperiences: Number.isFinite(minimum) ? minimum : 1 };
      } else if (type === "technique") {
        config = { keywords: raw.split(",").map((value) => value.trim()).filter(Boolean) };
      } else if (type === "academic_metric") {
        const value = Number.parseFloat(raw);
        config = Number.isFinite(value) ? minimumGradeConfig(gradeScale, value) : {};
      }

      rows.push({
        opportunityId: opportunity.id,
        type,
        label: label.slice(0, 180),
        description: descriptions[index]?.trim() || null,
        required: importance === "required",
        importance,
        config,
        sortOrder: index,
      });
    }

    const skillNames = formList(formData, "opportunitySkillName");
    const skillLevels = formData.getAll("opportunitySkillLevel").map(String);

    await db.transaction(async (tx) => {
      await tx.delete(opportunityCriteria).where(eq(opportunityCriteria.opportunityId, opportunity.id));
      if (rows.length > 0) await tx.insert(opportunityCriteria).values(rows);
    });
    // Replacing criteria drops existing applicants' stored results with them.
    queueOpportunityRegrade(opportunity.id);

    await db.delete(opportunitySkills).where(eq(opportunitySkills.opportunityId, opportunity.id));
    const seen = new Set<string>();
    const skillRows: { opportunityId: string; skillId: string; requirementLevel: "required" | "preferred" | "not_required" }[] = [];
    for (let index = 0; index < skillNames.length; index += 1) {
      const skillId = await ensureSkill(skillNames[index]);
      if (seen.has(skillId)) continue;
      seen.add(skillId);
      const level = skillLevels[index];
      skillRows.push({
        opportunityId: opportunity.id,
        skillId,
        requirementLevel: ["required", "preferred", "not_required"].includes(level)
          ? (level as "required" | "preferred" | "not_required")
          : "preferred",
      });
    }
    if (skillRows.length > 0) await db.insert(opportunitySkills).values(skillRows);

    await advance(opportunity.id, 4);
  } catch (error) {
    return toActionError(error, "save_criteria_step_failed");
  }

  redirect(`/researcher/opportunities/${opportunityId}/edit?step=5`);
}

export async function saveQuestionsStepAction(_prev: ActionResult | null, formData: FormData) {
  const opportunityId = String(formData.get("opportunityId") ?? "");

  try {
    const { opportunity } = await requireManagedOpportunity(opportunityId);

    const types = formData.getAll("questionType").map(String);
    const prompts = formData.getAll("questionPrompt").map(String);
    const helpTexts = formData.getAll("questionHelp").map(String);
    const requiredFlags = formData.getAll("questionRequired").map(String);
    const options = formData.getAll("questionOptions").map(String);
    const maxLengths = formData.getAll("questionMaxLength").map(String);

    const rows: (typeof opportunityQuestions.$inferInsert)[] = [];
    for (let index = 0; index < prompts.length; index += 1) {
      const prompt = prompts[index]?.trim();
      if (!prompt) continue;
      const type = types[index] as (typeof opportunityQuestions.$inferInsert)["type"];
      const config: Record<string, unknown> = {};
      if (type === "multiple_choice") {
        config.options = options[index]?.split(",").map((value) => value.trim()).filter(Boolean) ?? [];
      }
      const maxLength = Number.parseInt(maxLengths[index] ?? "", 10);
      if (Number.isFinite(maxLength) && (type === "long_text" || type === "short_text" || type === "paper_response")) {
        config.maxLength = maxLength;
      }
      rows.push({
        opportunityId: opportunity.id,
        type,
        prompt: prompt.slice(0, 600),
        helpText: helpTexts[index]?.trim() || null,
        required: requiredFlags[index] !== "false",
        config,
        sortOrder: index,
      });
    }

    // The paper and video questions belong to their own steps. Deleting and
    // recreating them here would cascade away every answer students gave to
    // them, so only the open questions are rewritten and those two keep their
    // rows, moved after the new list.
    await db.transaction(async (tx) => {
      await tx
        .delete(opportunityQuestions)
        .where(
          and(
            eq(opportunityQuestions.opportunityId, opportunity.id),
            notInArray(opportunityQuestions.type, [...STEP_OWNED_QUESTIONS]),
          ),
        );
      if (rows.length > 0) await tx.insert(opportunityQuestions).values(rows);
      for (const [offset, type] of STEP_OWNED_QUESTIONS.entries()) {
        await tx
          .update(opportunityQuestions)
          .set({ sortOrder: rows.length + offset })
          .where(and(eq(opportunityQuestions.opportunityId, opportunity.id), eq(opportunityQuestions.type, type)));
      }
    });

    await advance(opportunity.id, 5);
  } catch (error) {
    return toActionError(error, "save_questions_step_failed");
  }

  redirect(`/researcher/opportunities/${opportunityId}/edit?step=6`);
}

export async function savePaperStepAction(_prev: ActionResult | null, formData: FormData) {
  const opportunityId = String(formData.get("opportunityId") ?? "");
  const parsed = parseForm(paperStepSchema, formData);
  if (!parsed.ok) return parsed.result;

  try {
    const { opportunity } = await requireManagedOpportunity(opportunityId);

    await db.delete(opportunityResearchMaterials).where(eq(opportunityResearchMaterials.opportunityId, opportunity.id));

    if (parsed.data.materialTitle) {
      await db.insert(opportunityResearchMaterials).values({
        opportunityId: opportunity.id,
        type: "publication",
        title: parsed.data.materialTitle,
        authors: parsed.data.materialAuthors,
        url: parsed.data.materialUrl,
        doi: parsed.data.materialDoi,
        abstract: parsed.data.materialAbstract,
        context: parsed.data.materialContext,
        sortOrder: 0,
      });
    }

    const existing = await db
      .select()
      .from(opportunityQuestions)
      .where(and(eq(opportunityQuestions.opportunityId, opportunity.id), eq(opportunityQuestions.type, "paper_response")));

    if (parsed.data.includePaperQuestion && parsed.data.materialTitle) {
      const prompt = parsed.data.paperPrompt ?? DEFAULT_PAPER_PROMPT;
      if (existing[0]) {
        await db
          .update(opportunityQuestions)
          .set({ prompt, config: { maxLength: 3000 } })
          .where(eq(opportunityQuestions.id, existing[0].id));
      } else {
        const [{ count }] = await db
          .select({ count: sql<number>`count(*)::int` })
          .from(opportunityQuestions)
          .where(eq(opportunityQuestions.opportunityId, opportunity.id));
        await db.insert(opportunityQuestions).values({
          opportunityId: opportunity.id,
          type: "paper_response",
          prompt,
          helpText: "There is no correct answer. The researcher wants to see how you read a paper.",
          required: true,
          config: { maxLength: 3000 },
          sortOrder: count,
        });
      }
    } else if (existing[0]) {
      await db.delete(opportunityQuestions).where(eq(opportunityQuestions.id, existing[0].id));
    }

    await advance(opportunity.id, 6);
  } catch (error) {
    return toActionError(error, "save_paper_step_failed");
  }

  redirect(`/researcher/opportunities/${opportunityId}/edit?step=7`);
}

export async function saveVideoStepAction(_prev: ActionResult | null, formData: FormData) {
  const opportunityId = String(formData.get("opportunityId") ?? "");
  const parsed = parseForm(videoStepSchema, formData);
  if (!parsed.ok) return parsed.result;

  try {
    const { opportunity } = await requireManagedOpportunity(opportunityId);
    if (parsed.data.videoResponseEnabled && !(await isEnabled("VIDEO_RESPONSES_ENABLED"))) {
      return { ok: false as const, error: "Video responses are switched off on ResearchBridge at the moment." };
    }
    await applyVideoRequest(opportunity.id, parsed.data);
    await advance(opportunity.id, 7);
  } catch (error) {
    return toActionError(error, "save_video_step_failed");
  }

  revalidatePath(`/researcher/opportunities/${opportunityId}/applicants`, "layout");
  redirect(`/researcher/opportunities/${opportunityId}/edit?step=8`);
}

export async function publishOpportunityAction(_prev: ActionResult | null, formData: FormData) {
  const opportunityId = String(formData.get("opportunityId") ?? "");
  let queued = false;
  let verified = false;
  if (!checkboxValue(formData, "confirm")) {
    return { ok: false as const, error: "Confirm that the listing is accurate before publishing." };
  }

  try {
    const { user, opportunity } = await requireManagedOpportunity(opportunityId);
    verified = isVerifiedResearcher(user);
    const alreadyLive = opportunity.status === "published";
    // An account still being checked can submit for review, as on the one-page
    // form. One that was turned down cannot, nor can either change a live listing.
    if (!verified && (alreadyLive || user.researcherVerification === "rejected")) {
      return { ok: false as const, error: UNVERIFIED_RESEARCHER_MESSAGE };
    }

    const problems: string[] = [];
    if (!opportunity.title || opportunity.title === "Untitled research position") problems.push("a project title");
    if (!opportunity.deadline && !opportunity.futureOpportunity) problems.push("an application deadline");
    if (!alreadyLive && deadlinePassed(opportunity.deadline)) problems.push("a deadline that has not passed");
    if (!opportunity.department) problems.push("a department");

    const [{ durationCount }] = await db
      .select({ durationCount: sql<number>`count(*)::int` })
      .from(opportunityDurations)
      .where(eq(opportunityDurations.opportunityId, opportunity.id));
    if (durationCount === 0) problems.push("how long the position runs");

    if (problems.length > 0) {
      return {
        ok: false as const,
        error: `This listing still needs ${problems.join(", ")}. Listings without these are not published.`,
      };
    }

    // With moderation on, submitting queues the listing rather than publishing
    // it. The researcher is done either way; only visibility differs.
    const reviewRequired = (await isEnabled("OPPORTUNITY_REVIEW_REQUIRED")) || !verified;
    const nextStatus = reviewRequired && !alreadyLive ? "pending_review" : "published";

    queued = nextStatus === "pending_review";
    const now = new Date();
    await db.transaction(async (tx) => {
      await tx
        .update(opportunities)
        .set({
          status: nextStatus,
          publishedAt: nextStatus === "published" ? (opportunity.publishedAt ?? now) : opportunity.publishedAt,
          draftStep: TOTAL_STEPS,
          updatedAt: now,
        })
        .where(eq(opportunities.id, opportunity.id));
    });

    await recordEvent({
      name: "opportunity_published",
      userId: user.id,
      institutionId: opportunity.institutionId,
      subjectType: "opportunity",
      subjectId: opportunity.id,
    });
    await recordAudit({
      actorId: user.id,
      action: "opportunity_published",
      subjectType: "opportunity",
      subjectId: opportunity.id,
    });

    revalidatePath("/opportunities");
    revalidatePath("/researcher/opportunities");
    log.info("opportunity_published", { opportunityId: opportunity.id });
  } catch (error) {
    return toActionError(error, "publish_opportunity_failed");
  }

  // The applicants page is for verified accounts only.
  if (!verified) redirect("/researcher/opportunities");
  redirect(`/researcher/opportunities/${opportunityId}/applicants?${queued ? "queued" : "published"}=1`);
}

export async function changeOpportunityStatusAction(_prev: ActionResult | null, formData: FormData) {
  const opportunityId = String(formData.get("opportunityId") ?? "");
  const target = String(formData.get("status") ?? "");

  if (!["published", "closed", "unpublished", "archived", "pending_review"].includes(target)) {
    return { ok: false as const, error: "That status change is not allowed." };
  }

  try {
    const { user, opportunity } = await requireManagedOpportunity(opportunityId);
    // Closing or archiving stays open to anyone who owns the listing; only
    // putting it back in front of students needs the account to be verified.
    if (target === "published" && !isVerifiedResearcher(user)) {
      return { ok: false as const, error: UNVERIFIED_RESEARCHER_MESSAGE };
    }

    if (target === "published") {
      // Going live for the first time has its own checks and, when it is on, a review.
      if (!["closed", "unpublished", "published"].includes(opportunity.status)) {
        return { ok: false as const, error: "Open the listing and publish it from its last step." };
      }
      if (deadlinePassed(opportunity.deadline)) {
        return {
          ok: false as const,
          error: "The deadline has passed, so students could not apply. Choose Edit listing, set a new deadline, then publish.",
        };
      }
    }

    if (target === "archived") {
      const [{ count }] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(applications)
        .where(and(eq(applications.opportunityId, opportunity.id), sql`${applications.status} <> 'draft'`));
      if (count > 0 && opportunity.status !== "closed") {
        return {
          ok: false as const,
          error: "Close this position before archiving it. Applications are preserved either way.",
        };
      }
    }

    const now = new Date();
    await db
      .update(opportunities)
      .set({
        status: target as "published" | "closed" | "unpublished" | "archived" | "pending_review",
        closedAt: target === "closed" ? now : opportunity.closedAt,
        archivedAt: target === "archived" ? now : opportunity.archivedAt,
        publishedAt: target === "published" ? (opportunity.publishedAt ?? now) : opportunity.publishedAt,
        updatedAt: now,
      })
      .where(eq(opportunities.id, opportunity.id));

    await recordAudit({
      actorId: user.id,
      action: `opportunity_${target}`,
      subjectType: "opportunity",
      subjectId: opportunity.id,
      detail: { previousStatus: opportunity.status },
    });

    if (target === "closed" && opportunity.status !== "closed") await notifyPositionClosed(opportunity.id, opportunity.title);

    revalidatePath("/researcher/opportunities");
    revalidatePath("/opportunities");
    return { ok: true as const, data: undefined, message: `Position ${target}` };
  } catch (error) {
    return toActionError(error, "change_opportunity_status_failed");
  }
}
