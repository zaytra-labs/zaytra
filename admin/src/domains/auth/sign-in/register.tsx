import { registerModule } from "@/registry";
import dynamic from "next/dynamic";
import { LuLogIn as LoginOutlined } from "react-icons/lu";

registerModule({
  localization: { scopes: ["auth"] },
  key: "sign-in",
  domain: "auth",
  sidebar: {
    label: "admin.navigation.auth.signIn.signIn",
    icon: <LoginOutlined />,
    order: 1,
  },
  items: [
    {
      key: "sign-in",
      path: "/sign-in",
      component: dynamic(() => import("@/domains/auth/sign-in/sign-in-page")),
    },
    {
      key: "forgot-password",
      path: "/forgot-password",
      component: dynamic(() => import("@/domains/auth/components/recovery-page")),
    },
    {
      key: "reset-password",
      path: "/reset-password",
      component: dynamic(() => import("@/domains/auth/components/recovery-page")),
    },
    {
      key: "verify-email",
      path: "/verify-email",
      component: dynamic(() => import("@/domains/auth/components/recovery-page")),
    },
    {
      key: "confirm-email",
      path: "/confirm-email",
      component: dynamic(() => import("@/domains/auth/components/recovery-page")),
    },
  ],
});
