import type { ComponentProps } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "../../lib/utils";

// The shadcn Native Select wraps the browser control so it keeps native keyboard and touch behavior.
export function NativeSelect({ className, ...props }: ComponentProps<"select">) {
  return (
    <span data-slot="native-select-wrapper" className="native-select">
      <select
        data-slot="native-select"
        className={cn("h-10 w-full appearance-none rounded-md border border-input bg-background px-3 pe-9 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20 disabled:opacity-50", className)}
        {...props}
      />
      <ChevronDown aria-hidden="true" size={15} />
    </span>
  );
}
