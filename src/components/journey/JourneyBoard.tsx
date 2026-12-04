import type { CSSProperties, ReactNode } from "react";

import { NODE_BY_CODE, ORDERED_NODES, type TerritoryCode } from "@/journey/nodes";
import { cn } from "@/lib/utils";

type DistrictCode = TerritoryCode | "RESULT";

export type MapPoint = { x: number; y: number };
export type ActorDirection = "left" | "right" | "up" | "down";

const DISTRICT_POSITIONS: Record<DistrictCode, { x: number; y: number }> = {
  START: { x: 47.9, y: 48 },
  STRATEGY: { x: 35.1, y: 49.3 },
  GOVERNANCE: { x: 47.9, y: 48 },
  PROCESS: { x: 63.9, y: 55.3 },
  PEOPLE: { x: 63.5, y: 68.4 },
  FINANCE: { x: 37.8, y: 66.7 },
  RESULT: { x: 56.5, y: 70.9 },
};

const MAP_DISTRICTS = [
  {
    code: "GOVERNANCE",
    name: "Gestão e Governança",
    eyebrow: "Decisão e indicadores",
    color: "#10233f",
    left: 41.67,
    top: 21.84,
    width: 12.5,
    buildingLeft: 47.88,
    buildingTop: 39.93,
  },
  {
    code: "STRATEGY",
    name: "Estratégia",
    eyebrow: "Direção e mercado",
    color: "#1687d9",
    left: 15.92,
    top: 35.53,
    width: 10.8,
    buildingLeft: 35.03,
    buildingTop: 42.5,
  },
  {
    code: "PROCESS",
    name: "Processos",
    eyebrow: "Operação e rotina",
    color: "#f5aa16",
    left: 72.73,
    top: 36.84,
    width: 10.8,
    buildingLeft: 63.78,
    buildingTop: 46.64,
  },
  {
    code: "PEOPLE",
    name: "Pessoas",
    eyebrow: "Time e cultura",
    color: "#e84f8a",
    left: 70.92,
    top: 70,
    width: 10.8,
    buildingLeft: 65.14,
    buildingTop: 64.87,
  },
  {
    code: "FINANCE",
    name: "Financeiro",
    eyebrow: "Controle e resultado",
    color: "#20a47a",
    left: 20.37,
    top: 69.74,
    width: 10.8,
    buildingLeft: 37.7,
    buildingTop: 62.96,
  },
  {
    code: "RESULT",
    name: "Seu diagnóstico",
    eyebrow: "Destino final",
    color: "#e53935",
    left: 43.59,
    top: 74.21,
    width: 14.2,
    buildingLeft: 56.46,
    buildingTop: 70.2,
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
  precompletedDistricts,
  children,
}: {
  currentNodeCode: string | null;
  actorNodeCode?: string | null;
  answeredNodeCodes: Set<string>;
  precompletedDistricts: Set<string>;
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
  const atStartingPoint = Boolean(
    currentNodeCode && NODE_BY_CODE[currentNodeCode]?.territory === "START",
  );
  const currentDistrictName =
    (atStartingPoint
      ? "Ponto de partida"
      : MAP_DISTRICTS.find((district) => district.code === currentDistrict)?.name) ??
    "Gestão e Governança";

  return (
    <section
      className="flex h-full min-h-0 w-full items-center justify-center overflow-hidden bg-[#f8fbfe]"
      aria-label="Mapa da Jornada do Empreendedor"
    >
      <div
        className="journey-figma-map relative aspect-[1440/760] max-h-full w-full max-w-[1440px] overflow-hidden"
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
        <h1 className="figma-map-title">Jornada do Empreendedor</h1>
        <p className="figma-map-subtitle">
          Explore cada edifício. Sua jornada avança por áreas e verticais.
        </p>
        <div className="figma-map-surface" aria-hidden>
          <div className="figma-map-art">
            <MapAsset src="platform.svg" className="map-platform" />
            <MapAsset src="streets.svg" className="map-streets" />
            <MapAsset src="strategy-building.svg" className="map-strategy" />
            <MapAsset src="governance-building.svg" className="map-governance" />
            <MapAsset src="processes-building.svg" className="map-processes" />
            <MapAsset src="central-plaza.svg" className="map-plaza" />
            <MapAsset src="finance-building.svg" className="map-finance" />
            <MapAsset src="people-building.svg" className="map-people" />
            <MapAsset src="tree-west.svg" className="map-tree-west" />
            <MapAsset src="tree-north.svg" className="map-tree-north" />
            <MapAsset src="tree-east.svg" className="map-tree-east" />
            <MapAsset src="tree-south.svg" className="map-tree-south" />
            <MapAsset src="destination-flag.svg" className="map-destination" />
          </div>
        </div>
        <div className="figma-current-area h-[1rem]">
          <span />
          Você está em {currentDistrictName}
        </div>
        {MAP_DISTRICTS.map((district) => (
          <div key={district.code}>
            <DistrictBuildingState
              district={district}
              current={!atStartingPoint && district.code === currentDistrict}
              completed={isDistrictCompleted(
                district.code,
                currentDistrict,
                answeredNodeCodes,
                precompletedDistricts,
              )}
            />
            <DistrictProgressCard
              district={district}
              progress={districtProgress(
                district.code,
                currentDistrict,
                answeredNodeCodes,
                precompletedDistricts,
              )}
              current={!atStartingPoint && district.code === currentDistrict}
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
      className={cn(
        "figma-district-card",
        district.code === "RESULT" && "is-result",
        current && "is-current",
      )}
      style={
        {
          left: `${district.left}%`,
          top: `${district.top}%`,
          "--district-color": district.color,
          "--card-width": `${district.width}%`,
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

function MapAsset({ src, className }: { src: string; className: string }) {
  return (
    <img
      src={`/journey-map/${src}`}
      alt=""
      className={cn("figma-map-asset", className)}
      draggable={false}
    />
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

function districtProgress(
  code: DistrictCode,
  current: DistrictCode,
  answered: Set<string>,
  precompleted: Set<string>,
) {
  if (precompleted.has(code)) return 100;
  if (code === "RESULT") return current === "RESULT" ? 100 : 0;
  const codeIndex = DISTRICT_ORDER.indexOf(code);
  const currentIndex = DISTRICT_ORDER.indexOf(current);
  if (current === "RESULT" || (currentIndex >= 0 && codeIndex < currentIndex)) return 100;
  if (code !== current) return 0;
  const nodes = ORDERED_NODES.filter((node) => node.territory === code);
  const answeredCount = nodes.filter((node) => answered.has(node.code)).length;
  return Math.round((answeredCount / Math.max(nodes.length, 1)) * 100);
}

function isDistrictCompleted(
  code: DistrictCode,
  current: DistrictCode,
  answered: Set<string>,
  precompleted: Set<string>,
) {
  if (precompleted.has(code)) return true;
  if (code === "RESULT") return false;
  const nodes = ORDERED_NODES.filter((node) => node.territory === code);
  return nodes.length > 0 && nodes.every((node) => answered.has(node.code)) && code !== current;
}
