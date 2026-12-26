import { AUTHORIZE_QUERY } from "@/domains/workspace/graphql/queries";
import type { DocumentNode } from "graphql";
import type {
  AdminGraphqlApi,
  AdminModalApi,
  AdminNavigationApi,
  AdminNotificationsApi,
  AdminSdk,
  AdminUiApi,
  TypedDocumentNodeLike,
} from "zaytra/admin";
import type { ExtensionScope } from "../extension-scope";

export interface CreateExtensionSdkOptions {
  extension: AdminSdk["extension"];
  context: AdminSdk["context"];
  scope: ExtensionScope;
  projectTarget?: { organizationId: string; projectId: string };
  modals: AdminModalApi;
  navigation: AdminNavigationApi;
  graphql: {
    query<TVariables>(
      document: DocumentNode,
      variables: TVariables,
      options?: { fresh: boolean },
    ): Promise<unknown>;
    mutate<TVariables>(document: DocumentNode, variables: TVariables): Promise<unknown>;
  };
  notifications: AdminNotificationsApi;
  ui: AdminUiApi;
}

/** SDK of an active extension: after `scope.dispose()` requests are rejected and effects are ignored. */
export function createExtensionSdk({
  extension,
  context,
  scope,
  projectTarget,
  modals,
  navigation,
  graphql,
  notifications,
  ui,
}: CreateExtensionSdkOptions): AdminSdk {
  const guard = <TArgs extends unknown[], TResult>(operation: (...args: TArgs) => TResult) => {
    return (...args: TArgs): TResult => {
      scope.assertActive();
      return operation(...args);
    };
  };

  const guardEffect = <TArgs extends unknown[]>(operation: (...args: TArgs) => void) => {
    return (...args: TArgs): void => {
      if (!scope.isActive) {
        return;
      }
      operation(...args);
    };
  };

  const guardedGraphql: AdminGraphqlApi = {
    query: guard(
      <TData, TVariables>(
        document: TypedDocumentNodeLike<TData, TVariables>,
        variables: TVariables,
      ) => graphql.query(document as DocumentNode, variables) as Promise<TData>,
    ),
    mutate: guard(
      <TData, TVariables>(
        document: TypedDocumentNodeLike<TData, TVariables>,
        variables: TVariables,
      ) => graphql.mutate(document as DocumentNode, variables) as Promise<TData>,
    ),
  };

  const sdk: AdminSdk = {
    async checkPermission(resource, action) {
      scope.assertActive();
      if (context.scope === "operator") {
        return false;
      }
      const target =
        context.scope === "organization"
          ? { organizationId: context.organizationId, domain: "org" }
          : projectTarget && {
              organizationId: projectTarget.organizationId,
              domain: `project:${projectTarget.projectId}`,
            };
      if (!target) {
        return false;
      }
      const data = (await graphql.query(
        AUTHORIZE_QUERY,
        {
          input: { ...target, resource, action },
        },
        { fresh: true },
      )) as { authorizationCheck?: { allowed: boolean } } | undefined;
      scope.assertActive();
      return data?.authorizationCheck?.allowed === true;
    },
    extension: Object.freeze({ ...extension }),
    context: Object.freeze({
      ...context,
      grantedScopes: Object.freeze([...context.grantedScopes]),
    }),
    modals: {
      open: <TPayload, TResult>(modalId: string, payload: TPayload) => {
        scope.assertActive();
        return modals.open<TPayload, TResult>(modalId, payload);
      },
      openCore: (modal, input) => {
        scope.assertActive();
        return modals.openCore(modal, input);
      },
      closeCurrent: guard(modals.closeCurrent),
      setCurrentDirty: guard(modals.setCurrentDirty),
    },
    navigation: {
      openPath: guardEffect(navigation.openPath),
      replacePath: guardEffect(navigation.replacePath),
      openCorePath: guardEffect(navigation.openCorePath),
    },
    graphql: guardedGraphql,
    notifications: {
      success: guardEffect(notifications.success),
      error: guardEffect(notifications.error),
      info: guardEffect(notifications.info),
      warning: guardEffect(notifications.warning),
    },
    ui,
  };

  return Object.freeze(sdk);
}
