import { buildGraph, dijkstraFrom, pathTo, type ShortestPathTree } from './graph'
import { SnapIndex, splitEdgeAt } from './snap'
import type { Network, Point } from './types'

/** A point bound onto the road network: the node routes start or end at. */
export interface BoundAnchor {
  id: string
  point: Point
  node: number
  snapDistance: number
}

export interface PlannedRoute {
  originId: string
  coordinates: Point[]
  distance: number
  /** Set when the route was steered through the destination's `via` points. */
  viaCount?: number
  /** The shortest route's length, kept when `via` overrode it, for comparison. */
  autoDistance?: number
  /** The shortest route's line, kept when `via` overrode it (the CMS preview draws it). */
  autoCoordinates?: Point[]
}

/** A destination to route to. */
export interface Destination {
  id: string
  point: Point
  /**
   * "Route via" points, in order: the route runs origin -> via[0] -> ... ->
   * destination, each leg the shortest path, instead of the plain shortest
   * route. For when a longer road is the better drive. Each snaps to the
   * nearest road like the destination does.
   */
  via?: readonly Point[]
}

export interface RoutePlan {
  /** Keyed by destination id. A destination no origin reaches is absent. */
  routes: Map<string, PlannedRoute>
  /** Placement problems worth fixing in the CMS; the plan is still usable. */
  problems: string[]
}

/**
 * Routes from whichever origin reaches each destination, computed from the
 * pins as loaded rather than precomputed at build time — so moving a pin in
 * the CMS needs no rebuild.
 *
 * `base` is build-network's output: the road network with the origins
 * already split in (`origins` name their nodes). It's cloned, never mutated,
 * since each destination is spliced into the graph the same way.
 */
export function planRoutes(
  base: Network,
  origins: readonly BoundAnchor[],
  destinations: readonly Destination[],
  maxSnapDistance: number,
): RoutePlan {
  const network = structuredClone(base) as Network
  const problems: string[] = []

  // A fresh index per destination: each split changes the edges under it, so
  // two pins on one road each land on that road as the other left it.
  const bound: BoundAnchor[] = []
  // Each destination's via points, as nodes. A destination with any via
  // point too far from a road keeps its shortest route: a stray click in
  // the CMS shouldn't drag the route somewhere unexpected.
  const viaNodes = new Map<string, number[]>()
  for (const destination of destinations) {
    if (!destination.via?.length) continue
    const nodes: number[] = []
    for (const [i, point] of destination.via.entries()) {
      const snap = new SnapIndex(network).snap(point)
      if (!snap || snap.distance > maxSnapDistance) {
        problems.push(
          `"${destination.id}" route-via point ${i + 1} is ` +
            `${snap ? snap.distance.toFixed(1) : '∞'}u from the nearest road ` +
            `(limit ${maxSnapDistance}u) - ignoring its route-via points`,
        )
        nodes.length = 0
        break
      }
      nodes.push(splitEdgeAt(network, snap))
    }
    if (nodes.length) viaNodes.set(destination.id, nodes)
  }

  for (const destination of destinations) {
    const snap = new SnapIndex(network).snap(destination.point)
    if (!snap) {
      problems.push(`Cannot snap "${destination.id}": the network has no edges`)
      continue
    }
    if (snap.distance > maxSnapDistance) {
      problems.push(
        `"${destination.id}" is ${snap.distance.toFixed(1)}u from the nearest road ` +
          `(limit ${maxSnapDistance}u) - is the anchor in the right place?`,
      )
    }
    const node = splitEdgeAt(network, snap)
    bound.push({ id: destination.id, point: destination.point, node, snapDistance: snap.distance })
  }

  const graph = buildGraph(network)
  const routes = new Map<string, PlannedRoute>()
  const reachedBy = new Map<string, string[]>()
  const trees = new Map<number, ShortestPathTree>()
  const treeFrom = (node: number) => {
    let tree = trees.get(node)
    if (!tree) trees.set(node, (tree = dijkstraFrom(graph, node)))
    return tree
  }

  for (const origin of origins) {
    const tree = treeFrom(origin.node)
    for (const destination of bound) {
      const route = pathTo(network, tree, destination.node)
      if (!route) continue
      reachedBy.set(destination.id, [...(reachedBy.get(destination.id) ?? []), origin.id])
      if (routes.has(destination.id)) continue
      routes.set(destination.id, {
        originId: origin.id,
        coordinates: route.coordinates,
        distance: Math.round(route.distance * 10) / 10,
      })
    }
  }

  // Steer through the via points: one shortest-path leg per stop, from the
  // origin that reaches the destination. A leg that can't be made (a via
  // point on another network) leaves the shortest route in place.
  for (const destination of bound) {
    const via = viaNodes.get(destination.id)
    const auto = routes.get(destination.id)
    if (!via || !auto) continue
    const origin = origins.find((o) => o.id === auto.originId)!
    const stops = [origin.node, ...via, destination.node]
    const coordinates: Point[] = []
    let distance = 0
    let failed = false
    for (let i = 1; i < stops.length; i++) {
      const leg = pathTo(network, treeFrom(stops[i - 1]!), stops[i]!)
      if (!leg) {
        const to = i === stops.length - 1 ? 'the destination' : `route-via point ${i}`
        const from = i === 1 ? 'the origin' : `route-via point ${i - 1}`
        problems.push(
          `"${destination.id}" has no road from ${from} to ${to} - ignoring its route-via points`,
        )
        failed = true
        break
      }
      // Each leg starts where the last ended: drop the repeated point.
      coordinates.push(...(i === 1 ? leg.coordinates : leg.coordinates.slice(1)))
      distance += leg.distance
    }
    if (failed) continue
    routes.set(destination.id, {
      originId: auto.originId,
      coordinates,
      distance: Math.round(distance * 10) / 10,
      viaCount: via.length,
      autoDistance: auto.distance,
      autoCoordinates: auto.coordinates,
    })
  }

  // Every destination should be reachable from exactly one origin. Zero
  // means a dead pin; more than one means an unexpected connection between
  // what should be separate networks (the first origin wins).
  for (const destination of bound) {
    const reaching = reachedBy.get(destination.id) ?? []
    if (reaching.length === 0) problems.push(`"${destination.id}" is unreachable from every origin`)
    if (reaching.length > 1) {
      problems.push(
        `"${destination.id}" is reachable from multiple origins ` +
          `(${reaching.join(', ')}) — expected exactly one for separate networks`,
      )
    }
  }

  return { routes, problems }
}
