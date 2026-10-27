import { useEffect, useId, useRef, useState } from "react";
import { IconMore } from "../windows/icons";
import { listKey } from "./keys";

type MenuProps = {
  label: string;
  items: { id: string; label: string; onSelect: () => void }[];
};

export function Menu({ label, items }: MenuProps) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) {
      return;
    }
    const menu = document.getElementById(id);
    menu?.focus();
  }, [open, id]);

  function close(restore: boolean) {
    setOpen(false);
    setQuery("");
    if (restore) {
      trigger.current?.focus();
    }
  }

  return (
    <div className="relative inline-flex">
      <button
        ref={trigger}
        type="button"
        className="paa-icon-btn"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((current) => !current)}
      >
        <IconMore />
      </button>
      {open && (
        <div
          id={id}
          role="menu"
          tabIndex={-1}
          aria-label={label}
          className="paa-popover absolute top-full right-0 z-10 mt-1 min-w-36 p-1"
          onKeyDown={(event) => {
            if (event.key === "Tab") {
              return;
            }
            event.preventDefault();
            event.stopPropagation();
            const next = listKey(event.key, index, items.map((item) => item.label), query);
            setIndex(next.index);
            setQuery(next.query);
            if (next.choose) {
              items[next.index]?.onSelect();
              close(true);
            } else if (next.close) {
              close(true);
            }
          }}
        >
          {items.map((item, itemIndex) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              className="paa-option block w-full rounded-md px-2 py-1 text-left text-sm"
              tabIndex={itemIndex === index ? 0 : -1}
              onClick={() => {
                item.onSelect();
                close(true);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
