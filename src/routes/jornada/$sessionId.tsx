import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  JourneyBoard,
  type ActorDirection,
  type MapPoint,
} from "@/components/journey/JourneyBoard";
import { QuestionCard } from "@/components/journey/QuestionCard";
import {
  DiscoveryBackpack,
  DiscoveryModal,
  type Discovery,
} from "@/components/journey/DiscoveryLayer";
import { NODE_BY_CODE, RESULT_NODE, TERRITORY_BY_CODE } from "@/journey/nodes";
import { SERVICE_BY_CODE } from "@/journey/services";
import { calculateJourneyProgress, precompletedTerritories } from "@/journey/engine";
import { answerQuestionFn, getJourneyStateFn, trackEventFn } from "@/lib/journey.functions";

export const Route = createFileRoute("/jornada/$sessionId")({
  head: () => ({
    meta: [
      { title: "Sua jornada de gestão | VG Gestão de Resultados" },
      {
        name: "description",
        content:
          "Percorra os territórios de gestão da sua empresa e responda ao autodiagnóstico guiado da VG.",
      },
      { property: "og:title", content: "Sua jornada de gestão | VG Gestão de Resultados" },
      {
        property: "og:description",
        content: "Autodiagnóstico guiado por territórios de gestão empresarial.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: JourneyPage,
});

type State = Awaited<ReturnType<typeof getJourneyStateFn>>;
type VisualTerritory =
  "START" | "GOVERNANCE" | "STRATEGY" | "PROCESS" | "PEOPLE" | "FINANCE" | "RESULT";

// Coordenadas percentuais levantadas sobre os eixos das ruas do Figma (frame 1440 x 760).
// Cada destino termina na calçada/entrada, nunca no centro do prédio.
const MAP_ENTRANCES: Record<VisualTerritory, MapPoint> = {
  START: { x: 47.9, y: 48 },
  GOVERNANCE: { x: 47.9, y: 48 },
  STRATEGY: { x: 35.1, y: 49.3 },
  PROCESS: { x: 63.9, y: 55.3 },
  PEOPLE: { x: 63.5, y: 68.4 },
  FINANCE: { x: 37.8, y: 66.7 },
  RESULT: { x: 56.5, y: 70.9 },
};

const ROAD_HUB: MapPoint = { x: 50.45, y: 56.5 };
const ROAD_ROUTES: Record<VisualTerritory, MapPoint[]> = {
  START: [MAP_ENTRANCES.START, { x: 48.2, y: 51.5 }, ROAD_HUB],
  GOVERNANCE: [MAP_ENTRANCES.GOVERNANCE, { x: 48.2, y: 51.5 }, ROAD_HUB],
  STRATEGY: [
    MAP_ENTRANCES.STRATEGY,
    { x: 38, y: 48.5 },
    { x: 41, y: 50.5 },
    { x: 44, y: 54.5 },
    ROAD_HUB,
  ],
  PROCESS: [
    MAP_ENTRANCES.PROCESS,
    { x: 61, y: 54 },
    { x: 58.5, y: 51 },
    { x: 55, y: 51.5 },
    { x: 52.5, y: 54.5 },
    ROAD_HUB,
  ],
  PEOPLE: [
    MAP_ENTRANCES.PEOPLE,
    { x: 60, y: 67 },
    { x: 57, y: 66 },
    { x: 54.5, y: 62.5 },
    ROAD_HUB,
  ],
  FINANCE: [MAP_ENTRANCES.FINANCE, { x: 41, y: 64 }, { x: 44, y: 61 }, { x: 47, y: 58 }, ROAD_HUB],
  RESULT: [MAP_ENTRANCES.RESULT, { x: 54.5, y: 67.5 }, { x: 52.5, y: 62.5 }, ROAD_HUB],
};

const WALK_MS_PER_PERCENT = 54;
const INITIAL_MAP_PAUSE_MS = 2000;
const BUILDING_PAUSE_MS = 1000;
function JourneyPage() {
  const { sessionId } = Route.useParams();
  const getState = useServerFn(getJourneyStateFn);
  const answer = useServerFn(answerQuestionFn);

  const stateQuery = useQuery({
    queryKey: ["journey", sessionId],
    queryFn: () => getState({ data: { sessionId } }),
    staleTime: Infinity,
  });

  if (stateQuery.isLoading) {
    return <CenterMessage text="Carregando sua jornada..." />;
  }
  if (!stateQuery.data) {
    return (
      <CenterMessage text="Não encontramos essa jornada.">
        <Button asChild className="mt-4">
          <Link to="/jornada/inicio">Iniciar uma nova jornada</Link>
        </Button>
      </CenterMessage>
    );
  }

  return (
    <JourneyExperience
      initialState={stateQuery.data}
      answerQuestion={(vars) => answer({ data: { sessionId, ...vars } })}
    />
  );
}

export function JourneyExperience({
  initialState,
  answerQuestion,
  onCompleted,
  trackJourneyEvent,
}: {
  initialState: NonNullable<State>;
  answerQuestion: (vars: { nodeCode: string; optionCode: string }) => Promise<State>;
  onCompleted?: () => void;
  trackJourneyEvent?: (data: {
    sessionId: string;
    eventName: "discovery_shown";
    nodeCode: string;
    metadata: Record<string, unknown>;
  }) => Promise<unknown>;
}) {
  const navigate = useNavigate();
  const track = useServerFn(trackEventFn);
  const sessionId = initialState.session.id;

  const [override, setOverride] = useState<string | null>(null);
  const [discovery, setDiscovery] = useState<Discovery | null>(null);
  const [backpack, setBackpack] = useState<Discovery[]>([]);
  const [visualNodeCode, setVisualNodeCode] = useState<string | null>(null);
  const [actorPosition, setActorPosition] = useState<MapPoint>(MAP_ENTRANCES.START);
  const [actorDirection, setActorDirection] = useState<ActorDirection>("down");
  const [actorTransitionMs, setActorTransitionMs] = useState(0);
  const [actorEntering, setActorEntering] = useState(false);
  const [showActorLocator, setShowActorLocator] = useState(true);
  const [celebrating, setCelebrating] = useState(false);
  const [focusedNodeCode, setFocusedNodeCode] = useState<string | null>(null);
  const [questionOpen, setQuestionOpen] = useState(false);
  const [actorWalking, setActorWalking] = useState(false);
  const shownTerritories = useRef<Set<string>>(new Set());
  const discoveryRef = useRef<Discovery | null>(null);
  const pendingResult = useRef(false);
  const movementTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const animationRun = useRef(0);
  const actorTerritory = useRef<VisualTerritory>("START");

  const [state, setState] = useState<State | null>(initialState);
  const current = state ?? initialState;

  const clearMovementTimers = useCallback(() => {
    animationRun.current += 1;
    movementTimers.current.forEach((timer) => clearTimeout(timer));
    movementTimers.current = [];
  }, []);

  const scheduleMovementTimer = useCallback((callback: () => void, delay: number) => {
    const timer = setTimeout(callback, delay);
    movementTimers.current.push(timer);
  }, []);

  const animateToBoardNode = useCallback(
    (targetCode: string, onArrive: () => void) => {
      clearMovementTimers();
      const run = animationRun.current;
      const fromTerritory = actorTerritory.current;
      const toTerritory = territoryForNode(targetCode);

      const samePhysicalBuilding =
        fromTerritory === toTerritory ||
        ((fromTerritory === "START" || fromTerritory === "GOVERNANCE") &&
          (toTerritory === "START" || toTerritory === "GOVERNANCE"));

      if (samePhysicalBuilding) {
        actorTerritory.current = toTerritory;
        setActorPosition(MAP_ENTRANCES[toTerritory]);
        setVisualNodeCode(targetCode);
        setActorWalking(false);
        scheduleMovementTimer(onArrive, 80);
        return;
      }
      const fromRoad = ROAD_ROUTES[fromTerritory];
      const toRoad = ROAD_ROUTES[toTerritory];
      const route = [...fromRoad.slice(1), ...toRoad.slice(0, -1).reverse()];
      let previous = MAP_ENTRANCES[fromTerritory];
      let elapsed = 50;
      setActorWalking(true);
      setShowActorLocator(false);
      route.forEach((point) => {
        const duration = Math.max(
          180,
          Math.hypot(point.x - previous.x, point.y - previous.y) * WALK_MS_PER_PERCENT,
        );
        const direction = directionBetween(previous, point);
        scheduleMovementTimer(() => {
          if (animationRun.current !== run) return;
          setActorDirection(direction);
          setActorTransitionMs(duration);
          setActorPosition(point);
        }, elapsed);
        elapsed += duration;
        previous = point;
      });
      scheduleMovementTimer(() => {
        if (animationRun.current !== run) return;
        setActorEntering(true);
        setActorWalking(false);
        setVisualNodeCode(targetCode);
        actorTerritory.current = toTerritory;
      }, elapsed + 40);
      scheduleMovementTimer(() => {
        if (animationRun.current !== run) return;
        setActorEntering(false);
        onArrive();
      }, elapsed + BUILDING_PAUSE_MS);
    },
    [clearMovementTimers, scheduleMovementTimer],
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      const initialTarget = initialState.currentNode ?? RESULT_NODE;
      const initialTargetTerritory = territoryForNode(initialTarget);

      // START e GOVERNANCE compartilham o prédio inicial. Não existe caminhada
      // artificial ao abrir uma jornada nova ou retomada nesse ponto.
      if (initialTargetTerritory === "START" || initialTargetTerritory === "GOVERNANCE") {
        actorTerritory.current = initialTargetTerritory;
        setActorPosition(MAP_ENTRANCES.GOVERNANCE);
        setVisualNodeCode(initialTarget);
        setQuestionOpen(true);
        return;
      }

      animateToBoardNode(initialTarget, () => setQuestionOpen(true));
    }, INITIAL_MAP_PAUSE_MS);

    return () => clearTimeout(timer);
  }, [animateToBoardNode, initialState.currentNode]);

  useEffect(() => {
    return () => clearMovementTimers();
  }, [clearMovementTimers]);

  const mutation = useMutation({
    mutationFn: (vars: { nodeCode: string; optionCode: string }) => answerQuestion(vars),
    onSuccess: (next, vars) => {
      setOverride(null);
      const targetCode = next?.currentNode ?? RESULT_NODE;
      const completed = Boolean(next?.completed);

      if (!completed) {
        setState(next);
      }
      setFocusedNodeCode(targetCode);

      const node = NODE_BY_CODE[vars.nodeCode];
      const option = node?.options.find((o) => o.code === vars.optionCode);
      const scores = option?.scores ?? {};
      const top = Object.entries(scores)
        .filter(([, v]) => v >= 2)
        .sort((a, b) => b[1] - a[1])[0];
      if (top && node) {
        const service = SERVICE_BY_CODE[top[0]];
        if (service) {
          const item: Discovery = {
            serviceCode: service.code,
            text: service.discoveryText,
            territory: TERRITORY_BY_CODE[node.territory]?.name ?? "",
          };
          setBackpack((b) => [...b, item]);
          if (!shownTerritories.current.has(node.territory)) {
            shownTerritories.current.add(node.territory);
            discoveryRef.current = item;
            setDiscovery(item);
            void (trackJourneyEvent
              ? trackJourneyEvent({
                  sessionId,
                  eventName: "discovery_shown",
                  nodeCode: node.code,
                  metadata: { serviceCode: service.code },
                })
              : track({
                  data: {
                    sessionId,
                    eventName: "discovery_shown",
                    nodeCode: node.code,
                    metadata: { serviceCode: service.code },
                  },
                }));
          }
        }
      }
      animateToBoardNode(targetCode, () => {
        setFocusedNodeCode(null);
        if (completed) {
          pendingResult.current = true;
          setCelebrating(true);
          if (!discoveryRef.current) scheduleMovementTimer(goToResult, 1700);
          return;
        }
        setQuestionOpen(true);
      });
    },
    onError: () => {
      setActorWalking(false);
      setQuestionOpen(true);
    },
  });

  function goToResult() {
    if (onCompleted) {
      onCompleted();
      return;
    }
    navigate({
      to: "/resultado/$sessionId",
      params: { sessionId },
      search: { enviado: true },
    });
  }

  const nodeCode = override ?? current?.currentNode ?? null;
  const node = nodeCode ? NODE_BY_CODE[nodeCode] : null;
  const territory = node ? TERRITORY_BY_CODE[node.territory] : null;

  useEffect(() => {
    const timer = setTimeout(() => setShowActorLocator(false), 4200);
    return () => clearTimeout(timer);
  }, []);

  const answeredIndex = current?.path.indexOf(nodeCode ?? "") ?? -1;
  const previousNode = answeredIndex > 0 ? (current?.path[answeredIndex - 1] ?? null) : null;
  const selected = current?.answers.find((a) => a.nodeCode === nodeCode)?.optionCode ?? null;
  const answeredNodeCodes = useMemo(
    () => new Set((current?.answers ?? []).map((answer) => answer.nodeCode)),
    [current?.answers],
  );
  const precompletedDistricts = useMemo(
    () => new Set(precompletedTerritories(current?.answers ?? [])),
    [current?.answers],
  );

  if (!node) {
    return (
      <CenterMessage text="Sua jornada está concluída.">
        <Button className="mt-4" onClick={goToResult}>
          Ver meu mapa
        </Button>
      </CenterMessage>
    );
  }

  const totalAnswered = current.answers.length;
  const progress = calculateJourneyProgress(totalAnswered, Boolean(current.completed));

  return (
    <main className="relative flex h-svh flex-col overflow-hidden bg-[#f8fbfe]">
      <div className="absolute right-[4.5%] top-[9.5%] z-20">
        <DiscoveryBackpack discoveries={backpack} />
      </div>
      <div className="absolute inset-x-0 top-0 z-20 h-1 bg-transparent" aria-hidden>
        <div
          className="h-full bg-primary transition-all duration-500"
          style={{ width: `${progress}%` }}
        />
      </div>

      <div className="min-h-0 flex-1">
        <JourneyBoard
          currentNodeCode={focusedNodeCode ?? nodeCode}
          actorNodeCode={visualNodeCode ?? nodeCode}
          answeredNodeCodes={answeredNodeCodes}
          precompletedDistricts={precompletedDistricts}
          modalOpen={questionOpen}
          actorWalking={actorWalking}
          actorPosition={actorPosition}
          actorDirection={actorDirection}
          actorEntering={actorEntering}
          showActorLocator={showActorLocator}
          actorTransitionMs={actorTransitionMs}
          celebrating={celebrating}
        >
          <div className="flex h-full min-h-0 flex-col">
            <div className="min-h-0 flex-1">
              <QuestionCard
                node={node}
                territoryName={territory?.name ?? ""}
                selected={selected}
                saving={mutation.isPending}
                variant="board"
                onSelect={(optionCode) => {
                  setQuestionOpen(false);
                  mutation.mutate({ nodeCode: node.code, optionCode });
                }}
              />
            </div>

            <div className="mt-3 flex shrink-0 items-center justify-between">
              <Button
                variant="ghost"
                size="sm"
                disabled={!previousNode}
                onClick={() => {
                  clearMovementTimers();
                  setFocusedNodeCode(null);
                  setActorWalking(false);
                  const previousTerritory = territoryForNode(previousNode);
                  actorTerritory.current = previousTerritory;
                  setActorPosition(MAP_ENTRANCES[previousTerritory]);
                  setVisualNodeCode(previousNode);
                  setQuestionOpen(true);
                  setOverride(previousNode);
                }}
              >
                ← Revisar resposta anterior
              </Button>
              {override && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    clearMovementTimers();
                    setFocusedNodeCode(null);
                    setActorWalking(false);
                    const currentTerritory = territoryForNode(current?.currentNode);
                    actorTerritory.current = currentTerritory;
                    setActorPosition(MAP_ENTRANCES[currentTerritory]);
                    setVisualNodeCode(current?.currentNode ?? null);
                    setQuestionOpen(true);
                    setOverride(null);
                  }}
                >
                  Voltar para onde parei
                </Button>
              )}
            </div>
          </div>
        </JourneyBoard>
      </div>

      <DiscoveryModal
        discovery={discovery}
        onClose={() => {
          discoveryRef.current = null;
          setDiscovery(null);
          if (pendingResult.current) scheduleMovementTimer(goToResult, celebrating ? 850 : 0);
        }}
      />
    </main>
  );
}

function territoryForNode(nodeCode: string | null | undefined): VisualTerritory {
  if (!nodeCode || nodeCode === RESULT_NODE) return "RESULT";
  return (NODE_BY_CODE[nodeCode]?.territory ?? "START") as VisualTerritory;
}

function directionBetween(from: MapPoint, to: MapPoint): ActorDirection {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx < 0 ? "left" : "right";
  return dy < 0 ? "up" : "down";
}

function CenterMessage({ text, children }: { text: string; children?: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center px-6">
      <div className="text-center">
        <p className="text-muted-foreground">{text}</p>
        {children}
      </div>
    </main>
  );
}
