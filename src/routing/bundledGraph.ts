import graphJson from '@/data/graph.json';
import { buildGraphIndex, type GraphIndex } from './graph';
import type { SubwayGraph } from '@/types';

export const BUNDLED_GRAPH = graphJson as SubwayGraph;
export const BUNDLED_GRAPH_INDEX: GraphIndex = buildGraphIndex(BUNDLED_GRAPH);
export const KNOWN_EXTERNAL_STOP_IDS = new Set<string>(
  BUNDLED_GRAPH.knownExternalStopIds ?? [],
);
