(() => {
  var __defProp = Object.defineProperty;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

  // src/routing/heap.ts
  var MinHeap = class {
    constructor(capacity) {
      /** Node ids, heap-ordered by `priority`. */
      __publicField(this, "heap");
      /** Priority per node id (not per heap slot). */
      __publicField(this, "priority");
      /** Heap slot holding each node id, or -1 if absent. */
      __publicField(this, "position");
      __publicField(this, "size", 0);
      this.heap = new Int32Array(capacity);
      this.priority = new Float64Array(capacity);
      this.position = new Int32Array(capacity).fill(-1);
    }
    get length() {
      return this.size;
    }
    has(node) {
      return this.position[node] >= 0;
    }
    priorityOf(node) {
      return this.priority[node];
    }
    /** Insert, or lower an existing node's priority. Higher values are ignored. */
    push(node, priority) {
      const slot = this.position[node];
      if (slot >= 0) {
        if (priority >= this.priority[node]) return;
        this.priority[node] = priority;
        this.siftUp(slot);
        return;
      }
      const at = this.size++;
      this.heap[at] = node;
      this.priority[node] = priority;
      this.position[node] = at;
      this.siftUp(at);
    }
    /** Remove and return the lowest-priority node id, or -1 when empty. */
    pop() {
      if (this.size === 0) return -1;
      const top = this.heap[0];
      this.position[top] = -1;
      const last = this.heap[--this.size];
      if (this.size > 0) {
        this.heap[0] = last;
        this.position[last] = 0;
        this.siftDown(0);
      }
      return top;
    }
    siftUp(start) {
      const { heap, priority, position } = this;
      const node = heap[start];
      const value = priority[node];
      let at = start;
      while (at > 0) {
        const parentAt = at - 1 >> 1;
        const parent = heap[parentAt];
        if (priority[parent] <= value) break;
        heap[at] = parent;
        position[parent] = at;
        at = parentAt;
      }
      heap[at] = node;
      position[node] = at;
    }
    siftDown(start) {
      const { heap, priority, position, size } = this;
      const node = heap[start];
      const value = priority[node];
      let at = start;
      for (; ; ) {
        const left = 2 * at + 1;
        if (left >= size) break;
        const right = left + 1;
        let childAt = left;
        if (right < size && priority[heap[right]] < priority[heap[left]]) {
          childAt = right;
        }
        const child = heap[childAt];
        if (priority[child] >= value) break;
        heap[at] = child;
        position[child] = at;
        at = childAt;
      }
      heap[at] = node;
      position[node] = at;
    }
  };

  // src/routing/graph.ts
  function buildGraph(network) {
    const nodeCount = network.nodes.length;
    const degree = new Int32Array(nodeCount);
    const arcs = [];
    for (let id = 0; id < network.edges.length; id++) {
      const edge = network.edges[id];
      const weight = edge.len;
      if (!Number.isFinite(weight) || weight <= 0) continue;
      arcs.push({ from: edge.a, to: edge.b, edge: id, weight });
      degree[edge.a]++;
      if (!edge.oneWay) {
        arcs.push({ from: edge.b, to: edge.a, edge: id, weight });
        degree[edge.b]++;
      }
    }
    const offsets = new Int32Array(nodeCount + 1);
    for (let n = 0; n < nodeCount; n++) offsets[n + 1] = offsets[n] + degree[n];
    const arcTarget = new Int32Array(arcs.length);
    const arcEdge = new Int32Array(arcs.length);
    const arcWeight = new Float64Array(arcs.length);
    const cursor = Int32Array.from(offsets.subarray(0, nodeCount));
    for (const arc of arcs) {
      const at = cursor[arc.from]++;
      arcTarget[at] = arc.to;
      arcEdge[at] = arc.edge;
      arcWeight[at] = arc.weight;
    }
    return { nodeCount, offsets, arcTarget, arcEdge, arcWeight };
  }
  function dijkstraFrom(graph, source) {
    const { nodeCount, offsets, arcTarget, arcEdge, arcWeight } = graph;
    const dist = new Float64Array(nodeCount).fill(Infinity);
    const prev = new Int32Array(nodeCount).fill(-1);
    const prevEdge = new Int32Array(nodeCount).fill(-1);
    const settled = new Uint8Array(nodeCount);
    const heap = new MinHeap(nodeCount);
    dist[source] = 0;
    heap.push(source, 0);
    for (; ; ) {
      const node = heap.pop();
      if (node < 0) break;
      if (settled[node]) continue;
      settled[node] = 1;
      const base = dist[node];
      const end = offsets[node + 1];
      for (let arc = offsets[node]; arc < end; arc++) {
        const next = arcTarget[arc];
        if (settled[next]) continue;
        const candidate = base + arcWeight[arc];
        if (candidate < dist[next]) {
          dist[next] = candidate;
          prev[next] = node;
          prevEdge[next] = arcEdge[arc];
          heap.push(next, candidate);
        }
      }
    }
    return { source, dist, prev, prevEdge };
  }
  function pathTo(network, tree, target) {
    if (!Number.isFinite(tree.dist[target])) return null;
    const nodes = [target];
    const edges = [];
    let at = target;
    while (at !== tree.source) {
      const edge = tree.prevEdge[at];
      const parent = tree.prev[at];
      if (edge < 0 || parent < 0) return null;
      edges.push(edge);
      nodes.push(parent);
      at = parent;
    }
    nodes.reverse();
    edges.reverse();
    const coordinates = [];
    let distance2 = 0;
    for (let i = 0; i < edges.length; i++) {
      const edge = network.edges[edges[i]];
      const from = nodes[i];
      const geom = edge.a === from ? edge.geom : [...edge.geom].reverse();
      coordinates.push(...i === 0 ? geom : geom.slice(1));
      distance2 += edge.len;
    }
    if (edges.length === 0) coordinates.push(network.nodes[target]);
    return { nodes, edges, coordinates, distance: distance2, cost: tree.dist[target] };
  }

  // src/routing/types.ts
  function distance(p, q) {
    return Math.hypot(q[0] - p[0], q[1] - p[1]);
  }
  function polylineLength(geom) {
    let total = 0;
    for (let i = 1; i < geom.length; i++) total += distance(geom[i - 1], geom[i]);
    return total;
  }

  // src/routing/snap.ts
  function projectPointOnSegment(p, a, b) {
    const abx = b[0] - a[0];
    const aby = b[1] - a[1];
    const lengthSq = abx * abx + aby * aby;
    let t = 0;
    if (lengthSq > 0) {
      t = ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby) / lengthSq;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
    }
    const point = [a[0] + t * abx, a[1] + t * aby];
    const dx = p[0] - point[0];
    const dy = p[1] - point[1];
    return { point, t, dist2: dx * dx + dy * dy };
  }
  var SnapIndex = class {
    constructor(network, cellSize = 64) {
      __publicField(this, "network");
      __publicField(this, "cellSize");
      __publicField(this, "cells", /* @__PURE__ */ new Map());
      /** Parallel arrays: segment i belongs to edge `segEdge[i]` at `segIndex[i]`. */
      __publicField(this, "segEdge", []);
      __publicField(this, "segIndex", []);
      this.network = network;
      this.cellSize = cellSize;
      for (let edgeId = 0; edgeId < network.edges.length; edgeId++) {
        const geom = network.edges[edgeId].geom;
        for (let i = 0; i + 1 < geom.length; i++) {
          const ref = this.segEdge.length;
          this.segEdge.push(edgeId);
          this.segIndex.push(i);
          this.addToCells(ref, geom[i], geom[i + 1]);
        }
      }
    }
    key(cx, cy) {
      return `${cx},${cy}`;
    }
    addToCells(ref, a, b) {
      const size = this.cellSize;
      const minX = Math.floor(Math.min(a[0], b[0]) / size);
      const maxX = Math.floor(Math.max(a[0], b[0]) / size);
      const minY = Math.floor(Math.min(a[1], b[1]) / size);
      const maxY = Math.floor(Math.max(a[1], b[1]) / size);
      for (let cx = minX; cx <= maxX; cx++) {
        for (let cy = minY; cy <= maxY; cy++) {
          const key = this.key(cx, cy);
          const bucket = this.cells.get(key);
          if (bucket) bucket.push(ref);
          else this.cells.set(key, [ref]);
        }
      }
    }
    /**
     * Nearest point on the network. Searches an expanding ring of cells and only
     * stops once the ring's guaranteed-minimum distance exceeds the best hit, so
     * a near miss in a diagonal cell can't be skipped.
     */
    snap(p) {
      const size = this.cellSize;
      const cx = Math.floor(p[0] / size);
      const cy = Math.floor(p[1] / size);
      let best = null;
      let bestDist2 = Infinity;
      const maxRing = Math.ceil(
        Math.max(
          this.network.bounds[1][0] - this.network.bounds[0][0],
          this.network.bounds[1][1] - this.network.bounds[0][1]
        ) / size
      );
      for (let ring = 0; ring <= maxRing; ring++) {
        if (best && bestDist2 < Math.pow(Math.max(0, ring - 1) * size, 2)) break;
        for (let dx = -ring; dx <= ring; dx++) {
          for (let dy = -ring; dy <= ring; dy++) {
            if (ring > 0 && Math.abs(dx) !== ring && Math.abs(dy) !== ring) continue;
            const bucket = this.cells.get(this.key(cx + dx, cy + dy));
            if (!bucket) continue;
            for (const ref of bucket) {
              const edgeId = this.segEdge[ref];
              const segmentIndex = this.segIndex[ref];
              const geom = this.network.edges[edgeId].geom;
              const projection = projectPointOnSegment(
                p,
                geom[segmentIndex],
                geom[segmentIndex + 1]
              );
              if (projection.dist2 < bestDist2) {
                bestDist2 = projection.dist2;
                best = {
                  edgeId,
                  segmentIndex,
                  t: projection.t,
                  point: projection.point,
                  distance: Math.sqrt(projection.dist2),
                  offsetFromA: arcLengthTo(geom, segmentIndex, projection.point)
                };
              }
            }
          }
        }
      }
      return best;
    }
  };
  function arcLengthTo(geom, segmentIndex, point) {
    let total = 0;
    for (let i = 0; i < segmentIndex; i++) total += distance(geom[i], geom[i + 1]);
    return total + distance(geom[segmentIndex], point);
  }
  function splitEdgeAt(network, snap, epsilon = 1e-6) {
    const edge = network.edges[snap.edgeId];
    const geom = edge.geom;
    if (snap.offsetFromA <= epsilon) return edge.a;
    if (snap.offsetFromA >= edge.len - epsilon) return edge.b;
    const nodeId = network.nodes.length;
    network.nodes.push(snap.point);
    const head = [...geom.slice(0, snap.segmentIndex + 1), snap.point];
    const tail = [snap.point, ...geom.slice(snap.segmentIndex + 1)];
    const tailEdge = {
      a: nodeId,
      b: edge.b,
      len: polylineLength(tail),
      geom: tail,
      kind: edge.kind,
      ...edge.oneWay ? { oneWay: true } : {}
    };
    edge.b = nodeId;
    edge.geom = head;
    edge.len = polylineLength(head);
    network.edges.push(tailEdge);
    return nodeId;
  }

  // src/routing/planner.ts
  function planRoutes(base, origins, destinations, maxSnapDistance) {
    const network = structuredClone(base);
    const problems = [];
    const bound = [];
    const viaNodes = /* @__PURE__ */ new Map();
    for (const destination of destinations) {
      if (!destination.via?.length) continue;
      const nodes = [];
      for (const [i, point] of destination.via.entries()) {
        const snap = new SnapIndex(network).snap(point);
        if (!snap || snap.distance > maxSnapDistance) {
          problems.push(
            `"${destination.id}" route-via point ${i + 1} is ${snap ? snap.distance.toFixed(1) : "\u221E"}u from the nearest road (limit ${maxSnapDistance}u) - ignoring its route-via points`
          );
          nodes.length = 0;
          break;
        }
        nodes.push(splitEdgeAt(network, snap));
      }
      if (nodes.length) viaNodes.set(destination.id, nodes);
    }
    for (const destination of destinations) {
      const snap = new SnapIndex(network).snap(destination.point);
      if (!snap) {
        problems.push(`Cannot snap "${destination.id}": the network has no edges`);
        continue;
      }
      if (snap.distance > maxSnapDistance) {
        problems.push(
          `"${destination.id}" is ${snap.distance.toFixed(1)}u from the nearest road (limit ${maxSnapDistance}u) - is the anchor in the right place?`
        );
      }
      const node = splitEdgeAt(network, snap);
      bound.push({ id: destination.id, point: destination.point, node, snapDistance: snap.distance });
    }
    const graph = buildGraph(network);
    const routes = /* @__PURE__ */ new Map();
    const reachedBy = /* @__PURE__ */ new Map();
    const trees = /* @__PURE__ */ new Map();
    const treeFrom = (node) => {
      let tree = trees.get(node);
      if (!tree) trees.set(node, tree = dijkstraFrom(graph, node));
      return tree;
    };
    for (const origin of origins) {
      const tree = treeFrom(origin.node);
      for (const destination of bound) {
        const route = pathTo(network, tree, destination.node);
        if (!route) continue;
        reachedBy.set(destination.id, [...reachedBy.get(destination.id) ?? [], origin.id]);
        if (routes.has(destination.id)) continue;
        routes.set(destination.id, {
          originId: origin.id,
          coordinates: route.coordinates,
          distance: Math.round(route.distance * 10) / 10
        });
      }
    }
    for (const destination of bound) {
      const via = viaNodes.get(destination.id);
      const auto = routes.get(destination.id);
      if (!via || !auto) continue;
      const origin = origins.find((o) => o.id === auto.originId);
      const stops = [origin.node, ...via, destination.node];
      const coordinates = [];
      let distance2 = 0;
      let failed = false;
      for (let i = 1; i < stops.length; i++) {
        const leg = pathTo(network, treeFrom(stops[i - 1]), stops[i]);
        if (!leg) {
          const to = i === stops.length - 1 ? "the destination" : `route-via point ${i}`;
          const from = i === 1 ? "the origin" : `route-via point ${i - 1}`;
          problems.push(
            `"${destination.id}" has no road from ${from} to ${to} - ignoring its route-via points`
          );
          failed = true;
          break;
        }
        coordinates.push(...i === 1 ? leg.coordinates : leg.coordinates.slice(1));
        distance2 += leg.distance;
      }
      if (failed) continue;
      routes.set(destination.id, {
        originId: auto.originId,
        coordinates,
        distance: Math.round(distance2 * 10) / 10,
        viaCount: via.length,
        autoDistance: auto.distance,
        autoCoordinates: auto.coordinates
      });
    }
    for (const destination of bound) {
      const reaching = reachedBy.get(destination.id) ?? [];
      if (reaching.length === 0) problems.push(`"${destination.id}" is unreachable from every origin`);
      if (reaching.length > 1) {
        problems.push(
          `"${destination.id}" is reachable from multiple origins (${reaching.join(", ")}) \u2014 expected exactly one for separate networks`
        );
      }
    }
    return { routes, problems };
  }

  // tools/cms-routing.ts
  window.maytableRouting = { planRoutes };
})();
