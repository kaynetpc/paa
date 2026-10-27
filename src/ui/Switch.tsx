type SwitchProps = {
  checked: boolean;
  label: string;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
};

export function Switch({ checked, label, disabled = false, onChange }: SwitchProps) {
  return (
    <label className="inline-flex min-h-8 items-center gap-2 text-sm">
      <button
        type="button"
        role="switch"
        className="paa-switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
      />
      {label}
    </label>
  );
}
