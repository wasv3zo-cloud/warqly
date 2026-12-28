/** A page outline with a small mark per tool; one stroke style for the whole app. */
import type { ToolSlug } from "@/lib/tools";

const marks: Record<ToolSlug, string> = {
  "merge-pdf": "M3 8.5h3.5 M3 15.5h3.5 M9.5 12h5 M12 9.5v5",
  "split-pdf": "M6.5 12h11 M9 9.5l-2.5 2.5 2.5 2.5 M15 9.5l2.5 2.5-2.5 2.5",
  "remove-pages": "M9.5 13.5h5",
  "extract-pages": "M12 10v6 M9.5 13.5 12 16l2.5-2.5",
  "rotate-pdf": "M15 11.5a3 3 0 1 1-1-2.2 M14 7.8v1.8h-1.8",
  "jpg-to-pdf": "M9 16l2-2.5 1.5 1.5 1.5-2 1.5 3z M10.2 10.6a1 1 0 1 0 0-.1",
  "page-numbers": "M10.5 10l-.7 6 M13.5 10l-.7 6 M9 12h6 M8.6 14h6",
  watermark: "M8.5 17l7-7 M9.5 12.5c1-2.2 2.8-3.3 5-3",
  "compress-pdf": "M12 9v3.5 M10.2 10.8 12 12.6l1.8-1.8 M12 17.5V15 M10.2 16.2 12 14.4l1.8 1.8",
  "office-to-pdf": "M9 11l1 5 2-3.5 2 3.5 1-5",
  "pdf-to-word": "M9 11l1 5 2-3.5 2 3.5 1-5 M3.5 12h2 M4.5 11l1 1-1 1",
  "protect-pdf": "M9.8 13.5h4.4v3.5H9.8z M10.6 13.5v-1.3a1.4 1.4 0 0 1 2.8 0v1.3",
  "unlock-pdf": "M9.8 13.5h4.4v3.5H9.8z M10.6 13.5v-1.3a1.4 1.4 0 0 1 2.7-.5",
  "pdf-to-jpg": "M9 16l2-2.5 1.5 1.5 1.5-2 1.5 3z M3.5 12h2 M4.5 11l1 1-1 1",
  "pdf-to-excel": "M9 10.5h6v6H9z M9 13.5h6 M12 10.5v6",
  "repair-pdf": "M10 10.5l4 4 M14.5 10a1.5 1.5 0 0 1-2 2l-2.5 2.5a1 1 0 0 1-1.5-1.5L11 10.5a1.5 1.5 0 0 1 2-2",
  "organize-pdf": "M9 10h2.5v2.5H9z M12.5 10H15v2.5h-2.5z M9 14h2.5v2.5H9z M12.5 14H15v2.5h-2.5z",
  "sign-pdf": "M8.5 16c1.5-2.5 2.5-4 3.2-3.4.8.6-1 3.2.2 3.2 1 0 1.6-1.6 2.6-1.6.7 0 .5 1.2 1.5 1.2",
  "edit-pdf": "M9 16.5l1-3 4.5-4.5 2 2-4.5 4.5z",
  "crop-pdf": "M10 8.5v7.5h7.5 M8 10.5h7.5V18",
  "fill-form": "M9 10.5h6v2H9z M9 14.5h6v2H9z",
  "redact-pdf": "M9 10.5h6v1.8H9z M9 14h4v1.8H9z",
  "compare-pdf": "M12 9v9 M9.5 11h-1 M15.5 11h1 M9.5 14h-1 M15.5 14h1",
  "pdf-to-pptx": "M9 10.5h6v4.5H9z M12 15v2",
  "pdf-to-pdfa": "M9.5 16.5l2.5-6 2.5 6 M10.4 14.5h3.2",
  workflow: "M9 10.5h2.5v2H9z M12.5 15H15v2h-2.5z M10.2 12.5V16h2.3",
  "slides-handout": "M9 10h6v3H9z M9 15h6 M9 17h6",
  "create-form": "M9 10h6v2.2H9z M12 14v4 M10 16h4",
  "pdf-to-markdown": "M9 16v-5l2 2.5 2-2.5v5 M15.2 11v5 M14.2 15l1 1 1-1",
  "html-to-pdf": "M10 11l-2 2 2 2 M14 11l2 2-2 2",
  "ocr-pdf": "M9 10.5h6 M9 13h6 M9 15.5h3.5 M3.5 7V4.5H6 M20.5 7V4.5H18",
};

export function ToolIcon({ slug, className = "h-6 w-6" }: { slug: ToolSlug; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={1.75}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6.5 3.5h7l4 4v13h-11z M13.5 3.5v4h4" />
      <path d={marks[slug]} />
    </svg>
  );
}
