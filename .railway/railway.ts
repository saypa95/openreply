import { defineRailway, project, service } from "railway/iac";

// openreply владеет только сервисом `worker` (BullMQ: шлёт DM).
// Postgres, Redis, их тома и бакет в этом файле НЕ объявлены и именованному
// partial не принадлежат — apply их не трогает и не удаляет.
// См. https://docs.railway.com/infrastructure-as-code#multi-repo-projects
export const partial = "worker";

export default defineRailway(() => {
  // Деплой — `railway up` из этой папки (у Railway нет доступа к форку на
  // GitHub), поэтому `source` не задан.
  const worker = service("worker", {
    build: { buildCommand: "npm run db:generate", buildEnvironment: "V3", builder: "RAILPACK" },
    start: "npm run worker",
    // Как было в railway.json: при падении перезапускать до 10 раз.
    deploy: { restartPolicyType: "ON_FAILURE", restartPolicyMaxRetries: 10 },
    replicas: { ams: 1 },
  });

  return project("supportive-victory", {
    // Переменные сервиса живут в Railway, IaC их не трогает.
    variables: { managed: false },
    resources: [worker],
  });
});
