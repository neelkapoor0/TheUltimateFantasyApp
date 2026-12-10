import { MONTHS, copy } from "@/copy/en";
import { birthYearOptions } from "@/domain/age";
import { getCurrentYear } from "@/server/clock";
import { Field, Label, Select } from "@/components/ui/field";

/** Neutral birth month + year pickers. They don't hint at any age cutoff. */
export async function BirthFields({ defaultMonth, defaultYear }: { defaultMonth?: number; defaultYear?: number }) {
  const years = birthYearOptions(new Date(Date.UTC(await getCurrentYear(), 0, 1)));
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field>
        <Label htmlFor="birthMonth">{copy.ageGate.month}</Label>
        <Select id="birthMonth" name="birthMonth" required defaultValue={defaultMonth ? String(defaultMonth) : ""}>
          <option value="" disabled>
            {copy.ageGate.month}
          </option>
          {MONTHS.map((name, i) => (
            <option key={name} value={i + 1}>
              {name}
            </option>
          ))}
        </Select>
      </Field>
      <Field>
        <Label htmlFor="birthYear">{copy.ageGate.year}</Label>
        <Select id="birthYear" name="birthYear" required defaultValue={defaultYear ? String(defaultYear) : ""}>
          <option value="" disabled>
            {copy.ageGate.year}
          </option>
          {years.map((year) => (
            <option key={year} value={year}>
              {year}
            </option>
          ))}
        </Select>
      </Field>
    </div>
  );
}
