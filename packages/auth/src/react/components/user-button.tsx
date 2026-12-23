import { Children, isValidElement, useEffect, useState, type ReactNode } from "react";
import { useAuth, useAuthUi } from "../provider.js";
import { Dialog, DialogContent, DialogTitle } from "../ui/dialog.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.js";
import { LogOut, Settings } from "../ui/icons.js";
import { cn } from "../ui/utils.js";
import { UserAvatar, UserProfile } from "./user-profile.js";

export interface UserButtonProps {
  className?: string;
  /**
   * `modal` opens the account management in a dialog; `navigation` goes to `accountUrl`.
   * Default `modal`.
   */
  profileMode?: "modal" | "navigation";
  /** Show the name next to the avatar. */
  showName?: boolean;
  /** `UserButton.Action` and `UserButton.Link` items, shown before "Sign out". */
  children?: ReactNode;
  /** `UserProfile.Page` elements for the profile dialog. */
  userProfilePages?: ReactNode;
}

export interface UserButtonActionProps {
  label: string;
  labelIcon?: ReactNode;
  onClick(): void;
}
export interface UserButtonLinkProps {
  label: string;
  labelIcon?: ReactNode;
  href: string;
}
/** A custom menu item that runs `onClick`. */
function UserButtonAction(props: UserButtonActionProps) {
  void props;
  return null;
}
/** A custom menu item that navigates to `href`. */
function UserButtonLink(props: UserButtonLinkProps) {
  void props;
  return null;
}

/** The avatar menu of the signed-in user. Renders nothing when signed out. */
export function UserButton({
  className,
  profileMode = "modal",
  showName = false,
  children,
  userProfilePages,
}: UserButtonProps) {
  const { t, routes, navigate, element, hook, style } = useAuthUi();
  const { user, isSignedIn, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    // A sign-out, here or in another tab, closes the menu and the profile dialog.
    if (!isSignedIn) {
      setOpen(false);
    }
  }, [isSignedIn]);
  if (!isSignedIn || !user) {
    return null;
  }
  const items = Children.toArray(children).flatMap((child) => {
    if (!isValidElement(child)) {
      return [];
    }
    if (child.type === UserButtonAction) {
      const props = child.props as UserButtonActionProps;
      return [{ label: props.label, icon: props.labelIcon, run: props.onClick }];
    }
    if (child.type === UserButtonLink) {
      const props = child.props as UserButtonLinkProps;
      return [{ label: props.label, icon: props.labelIcon, run: () => navigate(props.href) }];
    }
    return [];
  });
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          data-zaytra-element="userButton"
          aria-label={t.openUserMenu}
          className={cn(
            "flex items-center gap-2 rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
            showName && "rounded-md px-1.5 py-1 hover:bg-accent",
            element("userButton").extra,
            className,
          )}
        >
          <UserAvatar user={user} className="size-8" />
          {showName ? (
            <span className="max-w-40 truncate text-sm font-medium">{user.name || user.email}</span>
          ) : null}
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          style={style}
          data-zaytra-element="userButtonMenu"
          className={cn("w-72", element("userButtonMenu").extra)}
        >
          <DropdownMenuLabel className="flex items-center gap-3 py-2 font-normal">
            <UserAvatar user={user} className="size-9" />
            <div className="min-w-0">
              {user.name ? <p className="truncate text-sm font-medium">{user.name}</p> : null}
              <p className="truncate text-sm text-muted-foreground">
                {user.email ?? user.phoneNumber}
              </p>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => (profileMode === "modal" ? setOpen(true) : navigate(routes.accountUrl))}
          >
            <Settings />
            {t.manageAccount}
          </DropdownMenuItem>
          {items.map((item) => (
            <DropdownMenuItem key={item.label} onSelect={item.run}>
              {item.icon}
              {item.label}
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem
            {...hook("secondaryButton")}
            onSelect={() => void signOut().catch(() => undefined)}
          >
            <LogOut />
            {t.signOut}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {profileMode === "modal" ? (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent
            closeLabel={t.close}
            className="max-h-[calc(100dvh-2rem)] max-w-3xl overflow-y-auto border-0 bg-transparent shadow-none"
            aria-describedby={undefined}
          >
            <DialogTitle className="sr-only">{t.manageAccount}</DialogTitle>
            <UserProfile>{userProfilePages}</UserProfile>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}

UserButton.Action = UserButtonAction;
UserButton.Link = UserButtonLink;
