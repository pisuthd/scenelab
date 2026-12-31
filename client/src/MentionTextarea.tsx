import { useEffect, useMemo, useRef, useState } from "react";
import { assetUrl, type Element } from "./api";

export default function MentionTextarea({
  value,
  onChange,
  elements,
  projectId,
  placeholder,
  rows = 3,
  onInsert,
}: {
  value: string;
  onChange: (value: string) => void;
  elements: Element[];
  projectId: string;
  placeholder?: string;
  rows?: number;
  onInsert?: (element: Element, value: string) => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState({ top: 0, left: 0 });

  const filtered = useMemo(() => {
    const needle = query.toLowerCase();
    const matches = needle
      ? elements.filter((element) => element.name.toLowerCase().includes(needle) || element.token.toLowerCase().includes(needle))
      : elements;
    return matches.slice(0, 6);
  }, [elements, query]);

  const updatePosition = () => {
    const textarea = textareaRef.current;
    const mirror = mirrorRef.current;
    if (!textarea || !mirror) return;
    const caret = textarea.selectionStart ?? value.length;
    mirror.style.width = `${textarea.clientWidth}px`;
    mirror.textContent = value.slice(0, caret);
    const marker = document.createElement("span");
    marker.textContent = "​";
    mirror.appendChild(marker);
    const lineHeight = Number.parseFloat(getComputedStyle(textarea).lineHeight) || 20;
    setPos({ top: marker.offsetTop + lineHeight, left: marker.offsetLeft });
    marker.remove();
  };

  useEffect(() => {
    if (open) requestAnimationFrame(updatePosition);
  }, [open, query, value]);

  const mentionBeforeCaret = (text: string, caret: number) => text.slice(0, caret).match(/@([\w.]*)$/);

  const syncMention = (text: string, caret: number) => {
    const match = mentionBeforeCaret(text, caret);
    setQuery(match?.[1] ?? "");
    setOpen(Boolean(match));
    setActive(0);
  };

  const insert = (element: Element) => {
    const textarea = textareaRef.current;
    const caret = textarea?.selectionStart ?? value.length;
    const match = mentionBeforeCaret(value, caret);
    if (!match) return;
    const start = caret - match[0].length;
    const token = `{{${element.token}.look}}`;
    const next = value.slice(0, start) + token + value.slice(caret);
    if (onInsert) onInsert(element, next);
    else onChange(next);
    setOpen(false);
    requestAnimationFrame(() => {
      textarea?.focus();
      const end = start + token.length;
      textarea?.setSelectionRange(end, end);
    });
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!open) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => Math.min(index + 1, filtered.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      const element = filtered[active];
      if (element) insert(element);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div className="mention-field">
      <textarea
        ref={textareaRef}
        value={value}
        rows={rows}
        placeholder={placeholder}
        onChange={(event) => {
          onChange(event.target.value);
          syncMention(event.target.value, event.target.selectionStart ?? event.target.value.length);
        }}
        onKeyDown={onKeyDown}
        onKeyUp={(event) => syncMention(value, event.currentTarget.selectionStart ?? value.length)}
        onClick={(event) => syncMention(value, event.currentTarget.selectionStart ?? value.length)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
      />
      <div ref={mirrorRef} className="mention-mirror" aria-hidden="true" />
      {open ? (
        <div className="mention-popover" style={{ top: pos.top, left: pos.left }} onMouseDown={(event) => event.preventDefault()}>
          {filtered.length === 0 ? (
            <div className="mention-empty">no elements yet</div>
          ) : (
            filtered.map((element, index) => (
              <button
                type="button"
                key={element.id}
                className={`mention-item${index === active ? " active" : ""}`}
                onMouseEnter={() => setActive(index)}
                onClick={() => insert(element)}
              >
                {element.refs[0] ? <img className="mention-thumb" src={assetUrl(projectId, element.refs[0])} alt="" /> : <span className="mention-thumb empty" />}
                <span className="mention-meta">
                  <strong>{element.name}</strong>
                  <span className="muted">
                    {element.token} · {element.type}
                  </span>
                </span>
                <span className="chip">{element.look ? "look" : "no look"}</span>
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
