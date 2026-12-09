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
  modals: AdminModalApi;
  navigation: AdminNavigationApi;
  graphql: {
    query<TVariables>(document: DocumentNode, variables: TVariables): Promise<unknown>;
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
