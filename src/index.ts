#!/usr/bin/env bun
import { Command } from "commander";
import { version } from "../package.json";
import { registerConfig } from "./commands/config";
import { registerAddServer } from "./commands/add-server";
import { registerAddSkill } from "./commands/add-skill";
import { registerInit } from "./commands/init";
import { registerSecrets } from "./commands/secrets";
import { registerSync } from "./commands/sync";
import { registerList } from "./commands/list";
import { registerImport } from "./commands/import";
import { registerUpgrade } from "./commands/upgrade";
import { registerSearch } from "./commands/search";
import { registerAudit } from "./commands/audit";
import { registerDaemon } from "./commands/daemon";
import { registerProxy } from "./commands/proxy";
import { registerRuntime } from "./commands/runtime";
import { registerPull } from "./commands/pull";
import { registerLockdown } from "./commands/lockdown";
import { registerWatch } from "./commands/watch";
import { registerRegistry } from "./commands/registry";
import { registerAgent } from "./commands/agent";
import { registerPlanValidate } from "./commands/plan-validate";
import { registerRoute } from "./commands/route";
import { registerDoctor } from "./commands/doctor";

const program = new Command();
program
  .name("vakt")
  .description("Secure MCP runtime — policy, audit, registry, multi-provider sync")
  .version(version);

registerConfig(program);
registerAddServer(program);
registerAddSkill(program);
registerInit(program);
registerSecrets(program);
registerSync(program);
registerList(program);
registerImport(program);
registerUpgrade(program);
registerSearch(program);
registerAudit(program);
registerDaemon(program);
registerProxy(program);
registerRuntime(program);
registerPull(program);
registerLockdown(program);
registerWatch(program);
registerRegistry(program);
registerAgent(program);
registerPlanValidate(program);
registerRoute(program);
registerDoctor(program);

if (import.meta.main) {
  program.parse();
}
