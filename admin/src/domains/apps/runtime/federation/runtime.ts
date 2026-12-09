"use client";

import * as React from "react";
import * as ReactDom from "react-dom";
import * as Antd from "antd";
import * as AntdStyle from "antd-style";
import * as AntdCssInJs from "@ant-design/cssinjs";
import * as ApolloClient from "@apollo/client";
import * as ApolloClientReact from "@apollo/client/react";
import * as AgGridReact from "ag-grid-react";
import * as AgGridCommunity from "ag-grid-community";
import * as ReactIntl from "react-intl";
import * as ReactHookForm from "react-hook-form";
import * as AdminSdk from "zaytra/admin";
import { ADMIN_SHARED_VERSIONS, type AdminSharedModule } from "zaytra/admin";
import type { ModuleFederation } from "@module-federation/enhanced/runtime";

let runtimePromise: Promise<ModuleFederation> | null = null;

/** Shell instances for each shared singleton from `ADMIN_SHARED_MODULES`. */
const SHARED_LIBRARIES: Record<AdminSharedModule, Record<string, unknown>> = {
  react: React,
  "react-dom": ReactDom,
  antd: Antd,
  "antd-style": AntdStyle,
  "@ant-design/cssinjs": AntdCssInJs,
  "@apollo/client": ApolloClient,
  "@apollo/client/react": ApolloClientReact,
  "ag-grid-react": AgGridReact,
  "ag-grid-community": AgGridCommunity,
  "react-intl": ReactIntl,
  "react-hook-form": ReactHookForm,
  "zaytra/admin": AdminSdk,
};

function sharedEntry(module: AdminSharedModule) {
  const version = ADMIN_SHARED_VERSIONS[module];
  return {
    version,
    scope: "default",
    lib: () => SHARED_LIBRARIES[module],
    shareConfig: { singleton: true, requiredVersion: `^${version}` },
  };
}

export function getFederationRuntime(): Promise<ModuleFederation> {
  if (!runtimePromise) {
    runtimePromise = import("@module-federation/enhanced/runtime").then(({ createInstance }) =>
      createInstance({
        name: "zaytra_admin_host",
        remotes: [],
        shared: Object.fromEntries(
          (Object.keys(SHARED_LIBRARIES) as AdminSharedModule[]).map((module) => [
            module,
            sharedEntry(module),
          ]),
        ),
      }),
    );
  }
  return runtimePromise;
}
