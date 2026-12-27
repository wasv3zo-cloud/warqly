/**
 * A file name on one line, as Explorer shows it: the extension always at the end and always visible.
 * The name is isolated from the extension, or digits and brackets beside Arabic letters move the dot.
 */
export function FileName({ name, className = "" }: { name: string; className?: string }) {
  const ext = name.match(/.(\.[A-Za-z0-9]{1,5})$/)?.[1] ?? "";
  return (
    <bdi dir="ltr" title={name} className={`inline-flex max-w-full align-bottom ${className}`}>
      <bdi className="truncate">{name.slice(0, name.length - ext.length)}</bdi>
      {ext && <span className="shrink-0">{ext}</span>}
    </bdi>
  );
}
