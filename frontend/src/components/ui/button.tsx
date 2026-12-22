import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { LoaderCircle } from "lucide-react";
import { cn } from "../../lib/utils";

const buttonVariants = cva(
  "ui-button inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-all disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4 [&_svg]:shrink-0",
  { variants: {
    variant: {
      default: "bg-primary text-primary-foreground shadow-xs hover:bg-primary/90",
      outline: "border border-input bg-background shadow-xs hover:bg-accent hover:text-accent-foreground",
      secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
      ghost: "hover:bg-accent hover:text-accent-foreground",
      destructive: "bg-destructive text-white hover:bg-destructive/90",
    },
    size: { default: "h-9 px-4 py-2", sm: "h-8 rounded-md gap-1.5 px-3", icon: "size-9" },
  }, defaultVariants: { variant: "outline", size: "default" } },
);

type ButtonProps = Omit<React.ComponentProps<"button">, "onClick"> & VariantProps<typeof buttonVariants> & {
  asChild?: boolean;
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => unknown;
};

function Button({ className, variant, size, asChild = false, onClick, disabled, children, ...props }: ButtonProps) {
  const [pending, setPending] = React.useState(false);
  const running = React.useRef(false);
  const Comp = asChild ? Slot : "button";
  return <Comp data-slot="button" type="button" className={cn(buttonVariants({ variant, size, className }))}
    disabled={disabled || pending} aria-busy={pending || undefined} {...props}
    onClick={async (event: React.MouseEvent<HTMLButtonElement>) => {
      if (running.current) return;
      running.current = true;
      try {
        const result = onClick?.(event);
        if (result && typeof (result as Promise<unknown>).then === "function") {
          setPending(true);
          await result;
        }
      } finally { running.current = false; setPending(false); }
    }}>
    {asChild ? children : <>{pending && <LoaderCircle className="animate-spin" aria-hidden="true" />}{children}</>}
  </Comp>;
}

export { Button };
