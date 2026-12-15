import type { MapModel, ModelNode } from "./types";

type Link = { node: ModelNode; parent: ModelNode };
type Neighbourhood = { center: ModelNode; direct: ModelNode[]; outer: Link[] };

/** The model also links notes to hubs and files. Only note-to-note edges are note links. */
export function orbitGraph(
  model: MapModel,
  lit: boolean[],
  sel: number | null,
): Neighbourhood | null {
  const visible = (i: number) =>
    lit[i] && model.nodes[i].kind === "note" && !model.nodes[i].locked;
  const neighbours = (n: ModelNode) =>
    n.nb.filter(visible).map((i) => model.nodes[i]);
  let center = sel !== null && visible(sel) ? model.nodes[sel] : null;
  if (!center) {
    let best = -1;
    for (const n of model.nodes) {
      if (!visible(n.i)) continue;
      const degree = n.nb.filter(visible).length;
      if (
        !center ||
        degree > best ||
        (degree === best && n.updatedAt > center.updatedAt)
      ) {
        best = degree;
        center = n;
      }
    }
  }
  if (!center) return null;
  const direct = neighbours(center);
  const seen = new Set([center, ...direct]);
  const outer: Link[] = [];
  for (const parent of direct) {
    for (const node of neighbours(parent)) {
      if (seen.has(node)) continue;
      seen.add(node);
      outer.push({ node, parent });
    }
  }
  return { center, direct, outer };
}

type Box = { x: number; y: number; w: number; h: number };
type Point = Link & Box;
const overlaps = (a: Box, b: Box) =>
  Math.abs(a.y - b.y) < (a.h + b.h) / 2 + 6 &&
  Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 8;

/** Reserve label room before placing any note. Each page includes the parent of
 * every outer note it shows. Only the current page becomes buttons and paths. */
export function orbitPage(
  { center, direct, outer }: Neighbourhood,
  width: number,
  height: number,
  two: boolean,
  requested: number,
) {
  const small = width < 600 || height < 330;
  const seed = {
    node: center,
    x: 0,
    y: 0,
    w: Math.min(width * 0.35, 220),
    h: small ? 64 : 94,
  };
  const w = Math.max(70, Math.min(width * 0.19, 130));
  const h = small ? 30 : 36;
  const rx = Math.min(width / 2 - w / 2 - 5, height * 0.85);
  const ry = Math.min(height / 2 - h / 2 - 5, width * 0.62);
  const innerScale = two ? 0.61 : 1;
  const ring = (count: number, scale: number) =>
    Array.from({ length: count }, (_, i) => {
      const a = (2 * Math.PI * i) / count;
      return {
        x: Math.sin(a) * rx * scale,
        y: -Math.cos(a) * ry * scale,
        w,
        h,
        a,
      };
    });

  // Find the largest evenly spaced inner ring that fits a full page.
  let inner = ring(Math.min(direct.length, two ? 8 : 12), innerScale);
  while (
    inner.length > 1 &&
    inner.some(
      (p, i) =>
        overlaps(p, seed) || inner.slice(0, i).some((q) => overlaps(p, q)),
    )
  )
    inner = ring(inner.length - 1, innerScale);
  const slots: typeof inner = [];
  if (two) {
    for (const p of ring(12, 1))
      if (![seed, ...inner, ...slots].some((q) => overlaps(p, q)))
        slots.push(p);
  }

  const groups: { nodes: ModelNode[]; links: Link[]; start: number }[] = [];
  let pages = direct.length ? 0 : 1;
  for (let i = 0; i < direct.length; i += inner.length) {
    groups.push({
      nodes: direct.slice(i, i + inner.length),
      links: [],
      start: 0,
    });
  }
  if (two) {
    const byParent = new Map(
      direct.map((n, i) => [n, groups[Math.floor(i / inner.length)]]),
    );
    for (const link of outer) byParent.get(link.parent)!.links.push(link);
  }
  for (const group of groups) {
    group.start = pages;
    pages += group.links.length
      ? Math.ceil(group.links.length / slots.length)
      : 1;
  }
  const page = Math.max(0, Math.min(requested, pages - 1));
  const group = groups.findLast((g) => g.start <= page);
  const points: Point[] = [];
  if (group) {
    const angles = new Map<ModelNode, number>();
    group.nodes.forEach((node, i) => {
      const slot = inner[Math.floor((i * inner.length) / group.nodes.length)];
      angles.set(node, slot.a);
      points.push({ ...slot, node, parent: center });
    });
    const start = (page - group.start) * slots.length;
    const links = group.links.slice(start, start + slots.length);
    for (const link of links) {
      const a = angles.get(link.parent)!;
      // Prefer the available slot closest to this parent's spoke.
      slots.sort((p, q) => Math.cos(q.a - a) - Math.cos(p.a - a));
      points.push({ ...slots.shift()!, ...link });
    }
    // Let long titles use the remaining space, splitting gaps between peers.
    for (const p of points) {
      let max = Math.min(212, width - 2 * Math.abs(p.x) - 8);
      for (const q of [seed, ...points]) {
        if (p === q || Math.abs(p.y - q.y) >= (p.h + q.h) / 2 + 6) continue;
        const gap = Math.abs(p.x - q.x) - 8;
        max = Math.min(max, q === seed ? gap * 2 - seed.w : gap);
      }
      p.w = max;
    }
  }
  return { seed, points, rx, ry, innerScale, page, pages };
}
