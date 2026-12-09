"use client";

import { useMutation } from "@apollo/client/react";
import { ProjectLocaleOperationAction } from "@/graphql/types";
import type { ApiProjectUpdatePayload, LocaleCode } from "@/graphql/types";
import {
  CREATE_PROJECT_LANGUAGE_MUTATION,
  DELETE_PROJECT_LANGUAGE_MUTATION,
  SET_PROJECT_LANGUAGE_ACTIVE_MUTATION,
  SET_DEFAULT_PROJECT_LANGUAGE_MUTATION,
} from "../graphql";

export const useLanguageSettingsMutations = () => {
  const [createMutation, createState] = useMutation<
    {
      projectMutation: {
        projectUpdate: ApiProjectUpdatePayload;
      };
    },
    {
      projectId: string;
      operations: {
        locales: Array<{
          action: ProjectLocaleOperationAction;
          code: LocaleCode;
          isActive?: boolean;
        }>;
      };
    }
  >(CREATE_PROJECT_LANGUAGE_MUTATION);
  const [deleteMutation, deleteState] = useMutation<
    {
      projectMutation: {
        projectUpdate: ApiProjectUpdatePayload;
      };
    },
    {
      projectId: string;
      operations: { locales: Array<{ action: ProjectLocaleOperationAction; code: LocaleCode }> };
    }
  >(DELETE_PROJECT_LANGUAGE_MUTATION);
  const [setDefaultMutation, setDefaultState] = useMutation<
    {
      projectMutation: {
        projectUpdate: ApiProjectUpdatePayload;
      };
    },
    {
      projectId: string;
      operations: { locales: Array<{ action: ProjectLocaleOperationAction; code: LocaleCode }> };
    }
  >(SET_DEFAULT_PROJECT_LANGUAGE_MUTATION);

  const [setActiveMutation, setActiveState] = useMutation<
    {
      projectMutation: {
        projectUpdate: ApiProjectUpdatePayload;
      };
    },
    {
      projectId: string;
      operations: {
        locales: Array<{
          action: ProjectLocaleOperationAction;
          code: LocaleCode;
          isActive: boolean;
        }>;
      };
    }
  >(SET_PROJECT_LANGUAGE_ACTIVE_MUTATION);

  return {
    createLanguage: async (projectId: string, code: LocaleCode) => {
      const result = await createMutation({
        variables: {
          projectId,
          operations: {
            locales: [{ action: ProjectLocaleOperationAction.Create, code, isActive: false }],
          },
        },
      });
      const payload = result.data?.projectMutation.projectUpdate;
      return {
        locale: payload?.project?.languageSettings.find((locale) => locale.code === code) ?? null,
        userErrors: [
          ...(payload?.userErrors ?? []),
          ...(payload?.operationResults.flatMap(({ errors }) => errors) ?? []),
        ],
      };
    },
    deleteLanguage: async (projectId: string, code: LocaleCode) => {
      const result = await deleteMutation({
        variables: {
          projectId,
          operations: { locales: [{ action: ProjectLocaleOperationAction.Delete, code }] },
        },
      });
      const payload = result.data?.projectMutation.projectUpdate;
      const operation = payload?.operationResults[0];
      return {
        deletedLocaleCode: operation?.applied ? code : null,
        userErrors: [...(payload?.userErrors ?? []), ...(operation?.errors ?? [])],
      };
    },
    setDefaultLanguage: async (projectId: string, locale: LocaleCode) => {
      const result = await setDefaultMutation({
        variables: {
          projectId,
          operations: {
            locales: [{ action: ProjectLocaleOperationAction.SetDefault, code: locale }],
          },
        },
      });
      const payload = result.data?.projectMutation.projectUpdate;
      const operation = payload?.operationResults[0];
      return {
        success: operation?.applied ?? false,
        userErrors: [...(payload?.userErrors ?? []), ...(operation?.errors ?? [])],
      };
    },
    setLanguageActive: async (projectId: string, code: LocaleCode, isActive: boolean) => {
      const result = await setActiveMutation({
        variables: {
          projectId,
          operations: {
            locales: [{ action: ProjectLocaleOperationAction.SetActive, code, isActive }],
          },
        },
      });
      const payload = result.data?.projectMutation.projectUpdate;
      const operation = payload?.operationResults[0];
      return {
        success: operation?.applied ?? false,
        userErrors: [...(payload?.userErrors ?? []), ...(operation?.errors ?? [])],
      };
    },
    creating: createState.loading,
    deleting: deleteState.loading,
    settingDefault: setDefaultState.loading,
    settingActive: setActiveState.loading,
    error:
      createState.error ??
      deleteState.error ??
      setDefaultState.error ??
      setActiveState.error ??
      null,
  };
};
