/** @e2eIgnore The page of every module declares its own scenarios. */
import { createPage } from "@/registry";
import { requestSurface } from "@/server/hosts/surface";

const { Page } = createPage({ surface: requestSurface });

export default Page;
