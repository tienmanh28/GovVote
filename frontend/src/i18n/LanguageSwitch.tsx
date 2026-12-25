// Nút VI | EN ở header.
import { M, setLang, useLang } from "./index.ts";

export function LanguageSwitch() {
  const lang = useLang();
  return (
    <div role="group" aria-label={M.lang.switcher} className="flex shrink-0 items-center">
      {(["vi", "en"] as const).map((value, i) => (
        <span key={value} className="flex items-center">
          {i > 0 && (
            <span aria-hidden className="text-muted">
              |
            </span>
          )}
          <button
            type="button"
            lang={value}
            aria-pressed={lang === value}
            onClick={() => setLang(value)}
            className={`min-h-11 min-w-11 rounded-xl px-2 text-sm font-semibold ${lang === value ? "fill-nav text-ink" : "text-body hover:bg-field"}`}
          >
            {value.toUpperCase()}
          </button>
        </span>
      ))}
    </div>
  );
}
