type SegmentedProps = {
  label: string;
  value: string;
  options: { id: string; label: string }[];
  onChange: (id: string) => void;
};

export function Segmented({ label, value, options, onChange }: SegmentedProps) {
  return (
    <div role="radiogroup" aria-label={label} className="paa-segment flex gap-1">
      {options.map((option) => {
        const selected = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={selected}
            className={selected ? "paa-btn paa-btn-primary" : "paa-btn paa-btn-secondary"}
            onClick={() => onChange(option.id)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
