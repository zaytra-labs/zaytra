export { runtimeDeclaration } from "./runtime-declaration.js";
export const loadServiceModule = () => import("./iam.module.js");

export const loadIamOperator = () => import("./operator.js");
