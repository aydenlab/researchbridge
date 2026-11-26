import { describe, expect, it } from "vitest";
import { canViewPerson, counterpartRole } from "@/lib/visibility";

const MCMASTER = "inst-mcmaster";
const WESTERN = "inst-western";

const student = { id: "s1", role: "student" as const, institutionId: MCMASTER };
const otherStudent = { id: "s2", role: "student" as const, institutionId: MCMASTER };
const researcher = { id: "r1", role: "researcher" as const, institutionId: MCMASTER };
const otherResearcher = { id: "r2", role: "researcher" as const, institutionId: MCMASTER };
const admin = { id: "a1", role: "admin" as const, institutionId: null };
const westernStudent = { id: "s3", role: "student" as const, institutionId: WESTERN };
const westernResearcher = { id: "r3", role: "researcher" as const, institutionId: WESTERN };

describe("who a signed-in account may browse", () => {
  it("lets the two sides see each other", () => {
    expect(canViewPerson(student, researcher)).toBe(true);
    expect(canViewPerson(researcher, student)).toBe(true);
  });

  it("hides students from other students", () => {
    expect(canViewPerson(student, otherStudent)).toBe(false);
  });

  it("hides researchers from other researchers", () => {
    expect(canViewPerson(researcher, otherResearcher)).toBe(false);
  });

  it("always lets someone see themselves", () => {
    expect(canViewPerson(student, student)).toBe(true);
    expect(canViewPerson(researcher, researcher)).toBe(true);
  });

  it("lets an admin see everyone, and everyone see an admin", () => {
    expect(canViewPerson(admin, student)).toBe(true);
    expect(canViewPerson(admin, researcher)).toBe(true);
    expect(canViewPerson(student, admin)).toBe(true);
    expect(canViewPerson(researcher, admin)).toBe(true);
  });

  it("hides accounts that have not picked a side yet", () => {
    expect(canViewPerson(student, { id: "n1", role: null, institutionId: MCMASTER })).toBe(false);
    expect(canViewPerson({ id: "n1", role: null, institutionId: MCMASTER }, student)).toBe(false);
  });
});

describe("one portal per university", () => {
  it("hides the other side when it is at a different university", () => {
    expect(canViewPerson(westernStudent, researcher)).toBe(false);
    expect(canViewPerson(researcher, westernStudent)).toBe(false);
    expect(canViewPerson(student, westernResearcher)).toBe(false);
    expect(canViewPerson(westernResearcher, student)).toBe(false);
  });

  it("connects the two sides inside the same university", () => {
    expect(canViewPerson(westernStudent, westernResearcher)).toBe(true);
    expect(canViewPerson(westernResearcher, westernStudent)).toBe(true);
  });

  it("treats an account with no university as belonging to none", () => {
    const unassigned = { id: "s4", role: "student" as const, institutionId: null };
    expect(canViewPerson(unassigned, { ...researcher, institutionId: null })).toBe(false);
    expect(canViewPerson(unassigned, researcher)).toBe(false);
  });

  it("keeps admins reachable from every portal, and able to see every portal", () => {
    expect(canViewPerson(westernStudent, admin)).toBe(true);
    expect(canViewPerson(admin, westernStudent)).toBe(true);
    expect(canViewPerson(admin, student)).toBe(true);
  });
});

describe("counterpartRole", () => {
  it("points each side at the other", () => {
    expect(counterpartRole("student")).toBe("researcher");
    expect(counterpartRole("researcher")).toBe("student");
  });

  it("gives an admin no single side to filter on", () => {
    expect(counterpartRole("admin")).toBeNull();
    expect(counterpartRole(null)).toBeNull();
  });
});
