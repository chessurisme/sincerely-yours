// Keep hardware-sensitive timing checks out of functional test workers.
import { spawnSync } from "node:child_process";
const run = spawnSync(process.execPath, ["--test", "--test-concurrency=1", "tests/search-speed.test.js", "tests/trim-speed.test.js"], { stdio: "inherit", env: { ...process.env, PERFORMANCE_TESTS: "1" } });
process.exit(run.status ?? 1);
