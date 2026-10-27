import { useId, useState } from "react";
import { listKey } from "./keys";

type ListboxProps = {
  label: string;
  value: string;
  options: { id: string; label: string }[];
  onChange: (id: string) => void;
};

export function Listbox({ label, value, options, onChange }: ListboxProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected = Math.max(0, options.findIndex((option) => option.id === value));
  const [index, setIndex] = useState(selected);

  function onKey(key: string) {
    const next = listKey(key, index, options.map((option) => option.label), query);
    setIndex(next.index);
    setQuery(next.query);
    if (next.choose) {
      const option = options[next.index];
      if (option) {
        onChange(option.id);
      }
    }
    if (next.close) {
      setOpen(false);
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        className="paa-btn paa-btn-secondary w-full justify-between"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span>{options[selected]?.label ?? label}</span>
        <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <ul
          id={id}
          role="listbox"
          aria-label={label}
          tabIndex={0}
          aria-activedescendant={options[index] ? `${id}-${options[index].id}` : undefined}
          className="paa-popover mt-1 max-h-36 overflow-auto p-1"
          onKeyDown={(event) => {
            if (["ArrowDown", "ArrowUp", "Home", "End", "Enter", "Escape"].includes(event.key) || event.key === " ") {
              event.preventDefault();
              event.stopPropagation();
            }
            onKey(event.key);
          }}
        >
          {options.map((option, optionIndex) => (
            <li
              key={option.id}
              id={`${id}-${option.id}`}
              role="option"
              aria-selected={option.id === value}
              className="paa-option rounded-md px-2 py-1 text-sm"
              onMouseDown={(event) => {
                event.preventDefault();
                onChange(option.id);
                setIndex(optionIndex);
                setOpen(false);
              }}
            >
              {option.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
