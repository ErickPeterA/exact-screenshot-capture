import type { CSSProperties, ReactNode } from "react";

import { NODE_BY_CODE, ORDERED_NODES, type TerritoryCode } from "@/journey/nodes";
import { cn } from "@/lib/utils";

type DistrictCode = TerritoryCode | "RESULT";

export type MapPoint = { x: number; y: number };
export type ActorDirection = "left" | "right" | "up" | "down";

const DISTRICT_POSITIONS: Record<DistrictCode, { x: number; y: number }> = {
  START: { x: 48, y: 43 },
  STRATEGY: { x: 27, y: 52 },
  GOVERNANCE: { x: 48, y: 43 },
  PROCESS: { x: 70, y: 49 },
  PEOPLE: { x: 68, y: 65 },
  FINANCE: { x: 37, y: 68 },
  RESULT: { x: 50, y: 56 },
};

const MAP_DISTRICTS = [
  {
    code: "GOVERNANCE",
    name: "Gestão e Governança",
    eyebrow: "Decisão e indicadores",
    color: "#10233f",
    left: 41.1,
    top: 24.1,
    buildingLeft: 49.8,
    buildingTop: 34,
  },
  {
    code: "STRATEGY",
    name: "Estratégia",
    eyebrow: "Direção e mercado",
    color: "#1687d9",
    left: 13.3,
    top: 36.75,
    buildingLeft: 26.8,
    buildingTop: 47,
  },
  {
    code: "PROCESS",
    name: "Processos",
    eyebrow: "Operação e rotina",
    color: "#f5aa16",
    left: 71,
    top: 36.75,
    buildingLeft: 72.2,
    buildingTop: 45,
  },
  {
    code: "PEOPLE",
    name: "Pessoas",
    eyebrow: "Time e cultura",
    color: "#e84f8a",
    left: 68.05,
    top: 72.1,
    buildingLeft: 68,
    buildingTop: 65,
  },
  {
    code: "FINANCE",
    name: "Financeiro",
    eyebrow: "Controle e resultado",
    color: "#20a47a",
    left: 19.05,
    top: 72.1,
    buildingLeft: 37,
    buildingTop: 68,
  },
  {
    code: "RESULT",
    name: "Seu diagnóstico",
    eyebrow: "Destino final",
    color: "#10233f",
    left: 42.35,
    top: 67.95,
    buildingLeft: 53.5,
    buildingTop: 66,
  },
] as const;

export function JourneyBoard({
  currentNodeCode,
  actorNodeCode,
  modalOpen = true,
  actorWalking = false,
  actorPosition,
  actorDirection = "down",
  actorEntering = false,
  showActorLocator = false,
  actorTransitionMs = 0,
  celebrating = false,
  answeredNodeCodes,
  children,
}: {
  currentNodeCode: string | null;
  actorNodeCode?: string | null;
  answeredNodeCodes: Set<string>;
  modalOpen?: boolean;
  actorWalking?: boolean;
  actorPosition?: MapPoint;
  actorDirection?: ActorDirection;
  actorEntering?: boolean;
  showActorLocator?: boolean;
  actorTransitionMs?: number;
  celebrating?: boolean;
  children: ReactNode;
}) {
  const currentDistrict = territoryForBoardNode(currentNodeCode);
  const actorDistrict = territoryForBoardNode(actorNodeCode ?? currentNodeCode);
  const resolvedActorPosition = actorPosition ?? DISTRICT_POSITIONS[actorDistrict];
  const modalPosition = DISTRICT_POSITIONS[currentDistrict];
  const currentDistrictName =
    MAP_DISTRICTS.find((district) => district.code === currentDistrict)?.name ??
    "Gestão e Governança";

  return (
    <section
      className="flex h-full min-h-0 w-full items-center justify-center overflow-hidden bg-[#f8fbfe]"
      aria-label="Mapa da Jornada do Empreendedor"
    >
      <div
        className="journey-figma-map relative aspect-[1440/936] max-h-full w-full max-w-[1440px] overflow-hidden"
        style={
          {
            "--actor-desktop-x": `${resolvedActorPosition.x}%`,
            "--actor-desktop-y": `${resolvedActorPosition.y}%`,
            "--actor-mobile-x": `${resolvedActorPosition.x}%`,
            "--actor-mobile-y": `${resolvedActorPosition.y}%`,
            "--actor-transition-ms": `${actorTransitionMs}ms`,
            "--modal-desktop-origin-x": `${modalPosition.x}%`,
            "--modal-desktop-origin-y": `${modalPosition.y}%`,
            "--modal-mobile-origin-x": `${modalPosition.x}%`,
            "--modal-mobile-origin-y": `${modalPosition.y}%`,
          } as CSSProperties
        }
      >
        <img
          src="/Content.svg"
          alt="Mapa empresarial com edifícios conectados pelas ruas da Jornada do Empreendedor"
          className="absolute inset-0 size-full select-none object-contain"
          draggable={false}
        />

        <span className="figma-subtitle-mask" aria-hidden />
        <span className="figma-location-mask" aria-hidden />
        <div className="figma-current-area" aria-live="polite">
          <span />
          Você está em {currentDistrictName}
        </div>
        {MAP_DISTRICTS.map((district) => (
          <div key={district.code}>
            <DistrictBuildingState
              district={district}
              current={district.code === currentDistrict}
              completed={isDistrictCompleted(district.code, currentDistrict, answeredNodeCodes)}
            />
            <DistrictProgressCard
              district={district}
              progress={districtProgress(district.code, currentDistrict, answeredNodeCodes)}
              current={district.code === currentDistrict}
            />
          </div>
        ))}

        <PixelEntrepreneur
          walking={actorWalking}
          direction={actorDirection}
          entering={actorEntering}
          showLocator={showActorLocator}
        />
        {celebrating && <FinishConfetti />}

        <div
          className={cn(
            "absolute inset-0 z-30 grid place-items-center bg-[#142238]/15 p-3 backdrop-blur-[2px] transition-opacity duration-150 sm:p-5",
            modalOpen ? "opacity-100" : "pointer-events-none opacity-0",
          )}
          aria-hidden={!modalOpen}
        >
          <div
            className={cn(
              "journey-question-modal flex max-h-[76svh] min-h-[360px] w-full max-w-2xl overflow-hidden rounded-lg border border-border bg-surface/95 p-5 shadow-lift sm:min-h-[420px] sm:p-6",
              modalOpen ? "is-open" : "is-closed",
            )}
          >
            {children}
          </div>
        </div>
      </div>
    </section>
  );
}

const CONFETTI = Array.from({ length: 34 }, (_, index) => ({
  left: 30 + ((index * 37) % 42),
  delay: (index % 9) * 55,
  duration: 900 + (index % 5) * 130,
  color: ["#1687d9", "#f5aa16", "#e84f8a", "#20a47a", "#10233f"][index % 5],
}));

function FinishConfetti() {
  return (
    <div className="finish-confetti" aria-hidden>
      {CONFETTI.map((piece, index) => (
        <span
          key={index}
          style={
            {
              left: `${piece.left}%`,
              "--confetti-delay": `${piece.delay}ms`,
              "--confetti-duration": `${piece.duration}ms`,
              "--confetti-color": piece.color,
              "--confetti-drift": `${(index % 2 ? 1 : -1) * (12 + (index % 6) * 4)}px`,
              "--confetti-drift-end": `${(index % 2 ? 1 : -1) * (22 + (index % 6) * 7)}px`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

function DistrictBuildingState({
  district,
  current,
  completed,
}: {
  district: (typeof MAP_DISTRICTS)[number];
  current: boolean;
  completed: boolean;
}) {
  return (
    <span
      className={cn("figma-building-state", current && "is-current", completed && "is-completed")}
      style={
        {
          "--district-color": district.color,
          "--building-left": `${district.buildingLeft}%`,
          "--building-top": `${district.buildingTop}%`,
        } as CSSProperties
      }
      aria-hidden
    >
      {completed && <span className="figma-building-check">✓</span>}
    </span>
  );
}

function DistrictProgressCard({
  district,
  progress,
  current,
}: {
  district: (typeof MAP_DISTRICTS)[number];
  progress: number;
  current: boolean;
}) {
  return (
    <div
      className={cn("figma-district-card", current && "is-current")}
      style={
        {
          left: `${district.left}%`,
          top: `${district.top}%`,
          "--district-color": district.color,
        } as CSSProperties
      }
      aria-current={current ? "step" : undefined}
    >
      <div className="flex items-center gap-2">
        <span className="size-3 shrink-0 rounded-full bg-[var(--district-color)]" />
        <div className="min-w-0">
          <p className="truncate text-[clamp(6px,0.7vw,10px)] uppercase leading-none text-slate-500">
            {district.eyebrow}
          </p>
          <p className="truncate text-[clamp(10px,1.15vw,16px)] font-bold leading-tight text-[#142238]">
            {district.name}
          </p>
        </div>
      </div>
      <div className="mt-[clamp(4px,0.6vw,8px)] h-[clamp(3px,0.48vw,7px)] overflow-hidden rounded-full bg-[#dce5ed]">
        <span
          className="block h-full rounded-full bg-[var(--district-color)] transition-[width] duration-700"
          style={{ width: `${progress}%` }}
        />
      </div>
    </div>
  );
}

function PixelEntrepreneur({
  walking,
  direction,
  entering,
  showLocator,
}: {
  walking: boolean;
  direction: ActorDirection;
  entering: boolean;
  showLocator: boolean;
}) {
  return (
    <div
      className={cn(
        "pixel-entrepreneur pointer-events-none absolute z-20",
        walking ? "is-walking" : "is-idle",
        `is-facing-${direction}`,
        entering && "is-entering",
      )}
      aria-hidden
    >
      <span className={cn("pixel-locator", !showLocator && "is-hidden")} />
      <span className="pixel-head" />
      <span className="pixel-body" />
      <span className="pixel-tie" />
      <span className="pixel-leg left" />
      <span className="pixel-leg right" />
      <span className="pixel-case" />
      <span className="pixel-shadow" />
    </div>
  );
}

function territoryForBoardNode(nodeCode: string | null | undefined): DistrictCode {
  if (!nodeCode || nodeCode === "RESULT") return "RESULT";
  const territory = NODE_BY_CODE[nodeCode]?.territory ?? "START";
  return territory === "START" ? "GOVERNANCE" : territory;
}

const DISTRICT_ORDER: DistrictCode[] = [
  "GOVERNANCE",
  "STRATEGY",
  "PROCESS",
  "PEOPLE",
  "FINANCE",
  "RESULT",
];

function districtProgress(code: DistrictCode, current: DistrictCode, answered: Set<string>) {
  if (code === "RESULT") return current === "RESULT" ? 100 : 0;
  const codeIndex = DISTRICT_ORDER.indexOf(code);
  const currentIndex = DISTRICT_ORDER.indexOf(current);
  if (current === "RESULT" || (currentIndex >= 0 && codeIndex < currentIndex)) return 100;
  if (code !== current) return 0;
  const nodes = ORDERED_NODES.filter((node) => node.territory === code);
  const answeredCount = nodes.filter((node) => answered.has(node.code)).length;
  return Math.round((answeredCount / Math.max(nodes.length, 1)) * 100);
}

function isDistrictCompleted(code: DistrictCode, current: DistrictCode, answered: Set<string>) {
  if (code === "RESULT") return false;
  const nodes = ORDERED_NODES.filter((node) => node.territory === code);
  return nodes.length > 0 && nodes.every((node) => answered.has(node.code)) && code !== current;
}
