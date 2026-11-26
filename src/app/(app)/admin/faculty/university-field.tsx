import { Field, Select } from "@/components/ui/field";

export type UniversityOption = { id: string; name: string };

/** Which portal the people being added belong to. */
export function UniversityField({
  id,
  universities,
  defaultValue = "",
}: {
  id: string;
  universities: UniversityOption[];
  defaultValue?: string;
}) {
  return (
    <Field
      label="University"
      htmlFor={id}
      hint="Matching by email domain places each address on its own. Choose a university for hospital or institute addresses."
    >
      <Select id={id} name="institutionId" defaultValue={defaultValue}>
        <option value="">Match by email domain</option>
        {universities.map((university) => (
          <option key={university.id} value={university.id}>
            {university.name}
          </option>
        ))}
      </Select>
    </Field>
  );
}
