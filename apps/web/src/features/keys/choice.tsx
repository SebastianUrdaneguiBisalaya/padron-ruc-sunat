import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from "@peru-ruc-lookup/ui/components/select";

interface ChoiceProps<T extends string> {
  label: string;
  value: T;
  options: readonly T[];
  names: Record<T, string>;
  onChange: (value: T) => void;
}

export function Choice<T extends string>({
  label,
  value,
  options,
  names,
  onChange,
}: ChoiceProps<T>) {
  return (
    <Select items={names} value={value} onValueChange={(next) => next && onChange(next)}>
      <SelectTrigger aria-label={label} className="max-w-full">
        <SelectValue className="truncate" />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option} value={option}>
            {names[option]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
