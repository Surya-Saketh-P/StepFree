import { describe, expect, it } from 'vitest';
import graphData from '@/data/graph.json';
import stationsData from '@/data/stations.json';
import type { SubwayGraph } from '@/types';

const graph = graphData as SubwayGraph;

describe('bundled subway graph invariants', () => {
  it('contains at least 40 accessible stations matching stations.json', () => {
    expect(graph.stations.length).toBeGreaterThanOrEqual(40);
    expect(stationsData.length).toBe(graph.stations.length);
    for (const st of graph.stations) {
      expect(st.ada).toBe(1);
      expect(typeof st.complexId).toBe('string');
      expect(st.complexId.length).toBeGreaterThan(0);
    }
  });

  it('has only accessible stations and positive minutes in every ride edge', () => {
    const stationIds = new Set(graph.stations.map((s) => s.id));
    expect(graph.rideEdges.length).toBeGreaterThan(0);

    for (const edge of graph.rideEdges) {
      expect(stationIds.has(edge.from)).toBe(true);
      expect(stationIds.has(edge.to)).toBe(true);
      expect(edge.from).not.toBe(edge.to);
      expect(edge.minutes).toBeGreaterThan(0);
      expect(Number.isFinite(edge.minutes)).toBe(true);
      expect(graph.routes[edge.route]).toBeDefined();
    }
  });

  it('has only accessible intra-complex stations and positive minutes in every transfer edge', () => {
    const stationById = new Map(graph.stations.map((s) => [s.id, s]));
    expect(graph.transferEdges.length).toBeGreaterThan(0);

    for (const edge of graph.transferEdges) {
      const fromStation = stationById.get(edge.from);
      const toStation = stationById.get(edge.to);
      expect(fromStation).toBeDefined();
      expect(toStation).toBeDefined();
      expect(fromStation?.complexId).toBe(toStation?.complexId);
      expect(edge.fromRoute).not.toBe(edge.toRoute);
      expect(edge.minutes).toBeGreaterThan(0);
    }
  });

  it('includes valid hex route colors from GTFS routes.txt', () => {
    for (const route of Object.values(graph.routes)) {
      expect(route.color).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(route.textColor).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
  });
});
