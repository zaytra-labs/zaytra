import type { ComponentType } from "react";
import { lazy } from "react";
import { modalStackRegistry, useModalStackContext, useModalStackStore } from "@/layouts/modals";
import type { IModalStackPayload } from "@/layouts/modals/types";
import {
  AdminSdkProvider,
  type AdminExtensionDescriptor,
  type AdminModalApi,
  type AdminModalProps,
  type AdminModalResult,
  type AdminSdk,
  type CoreModalContractMap,
} from "zaytra/admin";
import { loadExtensionModule } from "../federation/load-remote-module";
import { CORE_MODAL_TYPES } from "./core-modals";

interface ExtensionModalPayload extends IModalStackPayload {
  __extensionPayload: unknown;
  __extensionResolve: (result: AdminModalResult<unknown>) => void;
}

const extensionModalType = (owner: string, modalId: string): string => `${owner}:${modalId}`;

export function registerExtensionModals(
  descriptor: AdminExtensionDescriptor,
  owner: string,
  getSdk: () => AdminSdk,
): void {
  descriptor.modals.forEach((modalDescriptor) => {
    const RemoteModal = lazy(async () => {
      const remoteModule = await loadExtensionModule(descriptor, modalDescriptor.module);
      return {
        default: remoteModule.default as ComponentType<AdminModalProps>,
      };
    });

    function ScopedExtensionModal() {
      const { payload } = useModalStackContext();
      const extensionPayload = payload as ExtensionModalPayload;
      const sdk = getSdk();
      return (
        <AdminSdkProvider sdk={sdk}>
          <RemoteModal sdk={sdk} payload={extensionPayload.__extensionPayload} />
        </AdminSdkProvider>
      );
    }

    modalStackRegistry.register({
      type: extensionModalType(owner, modalDescriptor.id),
      owner,
      component: ScopedExtensionModal,
    });
  });
}

export function unregisterExtensionModals(owner: string): void {
  useModalStackStore.getState().closeByOwner(owner);
  modalStackRegistry.unregisterByOwner(owner);
}

export function createExtensionModalApi(
  descriptor: AdminExtensionDescriptor,
  owner: string,
): AdminModalApi {
  const resolveAndPop = <TResult,>(result: AdminModalResult<TResult>): void => {
    const store = useModalStackStore.getState();
    const current = store.peek();
    if (!current || current.owner !== owner) {
      return;
    }
    const payload = current.payload as ExtensionModalPayload;
    payload.__extensionResolve(result as AdminModalResult<unknown>);
    store.pop(current.uuid);
  };

  return {
    open: <TPayload, TResult>(modalId: string, payload: TPayload) => {
      const definition = descriptor.modals.find((modal) => modal.id === modalId);
      if (!definition) {
        return Promise.reject(new Error(`Modal "${descriptor.key}:${modalId}" is not declared`));
      }

      const missingScope = definition.requiredScopes.find(
        (scope) => !descriptor.grantedScopes.includes(scope),
      );
      if (missingScope) {
        return Promise.reject(new Error(`Modal "${modalId}" requires scope "${missingScope}"`));
      }

      return new Promise<AdminModalResult<TResult>>((resolve) => {
        let settled = false;
        const settle = (result: AdminModalResult<unknown>) => {
          if (settled) {
            return;
          }
          settled = true;
          resolve(result as AdminModalResult<TResult>);
        };
        useModalStackStore.getState().push(
          extensionModalType(owner, modalId),
          {
            __extensionPayload: payload,
            __extensionResolve: settle,
          },
          {
            owner,
            onRemoved: (reason) => settle({ status: "cancelled", reason }),
          },
        );
      });
    },
    openCore: <TKey extends keyof CoreModalContractMap>(
      modal: TKey,
      input: CoreModalContractMap[TKey]["input"],
    ) => {
      return new Promise<AdminModalResult<CoreModalContractMap[TKey]["result"]>>((resolve) => {
        let settled = false;
        const settle = (result: AdminModalResult<CoreModalContractMap[TKey]["result"]>) => {
          if (settled) {
            return;
          }
          settled = true;
          resolve(result);
        };
        const basePayload: IModalStackPayload = {};

        const picker = input as CoreModalContractMap["media.file.picker"]["input"];
        Object.assign(basePayload, {
          selectionMode: picker.multiple === false ? "single" : "multi",
          accept: picker.accept?.join(","),
          onConfirm: (files: Array<{ id: string }>) =>
            settle({
              status: "submitted",
              data: { fileIds: files.map((file) => file.id) },
            } as never),
        });

        useModalStackStore.getState().push(CORE_MODAL_TYPES[modal], basePayload, {
          owner,
          onRemoved: (reason) => settle({ status: "cancelled", reason }),
        });
      });
    },
    closeCurrent: <TResult,>(result?: TResult) =>
      resolveAndPop({ status: "submitted", data: result }),
    setCurrentDirty: (dirty: boolean) => {
      const store = useModalStackStore.getState();
      const current = store.peek();
      if (current?.owner === owner) {
        store.setDirty(current.uuid, dirty);
      }
    },
  };
}
