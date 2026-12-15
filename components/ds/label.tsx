import { cn } from "@/lib/utils";

interface LabelProps extends React.HTMLAttributes<HTMLDivElement> {
  accent?: boolean;
  as?: "div" | "span";
}

export function Label({ accent = false, as: Tag = "div", className, children, ...rest }: LabelProps) {
  return (
    <Tag
      className={cn(
        "font-sans text-[13px] tracking-[.01em] first-letter:uppercase font-medium",
        accent ? "text-accent" : "text-ink-3",
        className,
      )}
      {...rest}
    >
      {children}
    </Tag>
  );
}
