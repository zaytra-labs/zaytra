import {
  cloneElement,
  isValidElement,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { useAuth, useAuthUi, withReturnUrl } from "../provider.js";
import { Button } from "../ui/button.js";

interface ActionButtonProps {
  /** Your own button element; the component adds the click handler. */
  children?: ReactNode;
  /** Page to return to afterwards. Default: the current page. */
  redirectUrl?: string;
}

type Clickable = ReactElement<{ onClick?: (event: MouseEvent<HTMLElement>) => void }>;

function trigger(children: ReactNode, fallback: string, onClick: () => void) {
  if (isValidElement(children)) {
    const own = (children as Clickable).props.onClick;
    // The element's own handler runs first and may cancel the action with preventDefault().
    return cloneElement(children as Clickable, {
      onClick: (event: MouseEvent<HTMLElement>) => {
        own?.(event);
        if (!event.defaultPrevented) {
          event.preventDefault();
          onClick();
        }
      },
    });
  }
  return (
    <Button variant="outline" onClick={onClick}>
      {children ?? fallback}
    </Button>
  );
}

function here() {
  return window.location.pathname + window.location.search + window.location.hash;
}

/** Opens the sign-in page and returns here afterwards: `<SignInButton><a>Log in</a></SignInButton>`. */
export function SignInButton({ children, redirectUrl }: ActionButtonProps) {
  const { routes, navigate, t, returnUrlParam } = useAuthUi();
  return trigger(children, t.signInLink, () =>
    navigate(withReturnUrl(routes.signInUrl, redirectUrl ?? here(), returnUrlParam)),
  );
}

/** Opens the sign-up page and returns here afterwards. */
export function SignUpButton({ children, redirectUrl }: ActionButtonProps) {
  const { routes, navigate, t, returnUrlParam } = useAuthUi();
  return trigger(children, t.signUpLink, () =>
    navigate(withReturnUrl(routes.signUpUrl, redirectUrl ?? here(), returnUrlParam)),
  );
}

/** Signs out on this device, or everywhere, then goes to `redirectUrl` or `afterSignOutUrl`. */
export function SignOutButton({
  children,
  redirectUrl,
  everywhere,
}: ActionButtonProps & { everywhere?: boolean }) {
  const { signOut } = useAuth();
  const { t } = useAuthUi();
  return trigger(children, everywhere ? t.signOutEverywhere : t.signOut, () => {
    void signOut({ everywhere, redirectUrl }).catch(() => undefined);
  });
}
