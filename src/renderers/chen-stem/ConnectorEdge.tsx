/* This file intentionally exports pure route helpers beside the edge adapter
 * so renderer tests can verify geometry without mounting React Flow. */
/* eslint-disable react-refresh/only-export-components */
import { BaseEdge, EdgeLabelRenderer, Position, type Edge, type EdgeProps } from '@xyflow/react'
import type { Cardinality, Point } from '../../domain/types'
import { cardinalityLabel } from '../../domain/types'

export type ConnectorData = {
  connectorKind?: 'participant' | 'attribute' | 'generalization'
  relationshipId?: string
  generalizationId?: string
  cardinality?: Cardinality
  targetCardinality?: Cardinality
  straight?: boolean
  side?: 'north' | 'east' | 'south' | 'west'
  sourceKind?: 'entity' | 'relationship'
  selected?: boolean
  cardinalityPending?: boolean
  recursiveOffset?: number
  /** Distance each end sits from the middle of its side, along that side. */
  sourceShift?: number
  targetShift?: number
  onCardinalityDoubleClick?: () => void
}

type ConnectorEdgeType = Edge<ConnectorData>

export type RoutePoint = Point

const horizontal = (position?: Position) => position === Position.Left || position === Position.Right
const vertical = (position?: Position) => position === Position.Top || position === Position.Bottom

function withoutDuplicatePoints(points: RoutePoint[]): RoutePoint[] {
  return points.filter((point, index) => index === 0 || point.x !== points[index - 1].x || point.y !== points[index - 1].y)
}

/** A small deterministic Manhattan router. It intentionally does not inspect
 * other nodes: the academic diagram benefits more from stable elbows than a
 * surprising obstacle-avoidance detour. */
export function orthogonalRoute(
  source: RoutePoint,
  target: RoutePoint,
  sourcePosition?: Position,
  targetPosition?: Position,
): RoutePoint[] {
  if (source.x === target.x || source.y === target.y) return [source, target]

  if (horizontal(sourcePosition) && vertical(targetPosition)) {
    return [source, { x: target.x, y: source.y }, target]
  }
  if (vertical(sourcePosition) && horizontal(targetPosition)) {
    return [source, { x: source.x, y: target.y }, target]
  }

  if (horizontal(sourcePosition) && horizontal(targetPosition)) {
    const x = Math.round((source.x + target.x) / 2)
    return [source, { x, y: source.y }, { x, y: target.y }, target]
  }
  if (vertical(sourcePosition) && vertical(targetPosition)) {
    const y = Math.round((source.y + target.y) / 2)
    return [source, { x: source.x, y }, { x: target.x, y }, target]
  }

  // Static snapshots and custom handles may omit Position. Pick the dominant
  // axis and retain the same one/two-elbow shape.
  if (Math.abs(target.x - source.x) >= Math.abs(target.y - source.y)) {
    return [source, { x: target.x, y: source.y }, target]
  }
  return [source, { x: source.x, y: target.y }, target]
}

export function routePath(points: RoutePoint[]): string {
  const clean = withoutDuplicatePoints(points)
  return clean.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ')
}

/** Move a handle point along the side it sits on. */
export function shiftAlongSide(point: Point, position: Position | undefined, shift = 0): Point {
  if (!shift) return point
  return position === Position.Left || position === Position.Right
    ? { x: point.x, y: point.y + shift }
    : { x: point.x + shift, y: point.y }
}

/** Offset a recursive participant at both ends of its connector. Source
 * points sit on a rectangular entity edge; target points sit on the diamond
 * boundary, so the latter must move inward as it moves along the edge. */
export function offsetConnectionPoint(
  point: Point,
  position: Position | undefined,
  offset: number,
  end: 'source' | 'target',
): Point {
  if (!offset) return point
  if (end === 'source') {
    return position === Position.Left || position === Position.Right
      ? { x: point.x, y: point.y + offset }
      : { x: point.x + offset, y: point.y }
  }
  if (position === Position.Left) return { x: point.x + Math.abs(offset), y: point.y + offset }
  if (position === Position.Right) return { x: point.x - Math.abs(offset), y: point.y + offset }
  if (position === Position.Top) return { x: point.x + offset, y: point.y + Math.abs(offset) }
  if (position === Position.Bottom) return { x: point.x + offset, y: point.y - Math.abs(offset) }
  return { x: point.x + offset, y: point.y }
}

/** Rough rendered box of a cardinality label (13px text plus 5px/2px
 * padding). Estimated rather than measured so placement stays pure. */
export function cardinalityLabelSize(text: string) {
  return { width: Math.ceil(Array.from(text).length * 7.5) + 10, height: 18 }
}

/** Gap kept between a label and the node boundary / connector it annotates. */
const LABEL_NODE_GAP = 6
const LABEL_LINE_GAP = 3

/** Anchor a cardinality beside the connector, just outside the node at one
 * end of the route. The label box is pushed along the first segment far
 * enough to clear the node boundary, then offset perpendicular to the
 * segment by its own half-extent so it never sits on the line. The side is
 * chosen away from the route's first elbow so the label does not collide
 * with the next segment either. */
export function cardinalityLabelPosition(
  points: RoutePoint[],
  end: 'start' | 'end' = 'start',
  text = '(0,n)',
  preferredSide?: -1 | 1,
): Point {
  const clean = withoutDuplicatePoints(points)
  if (clean.length < 2) return clean[0] ?? { x: 0, y: 0 }
  const path = end === 'start' ? clean : [...clean].reverse()
  const [origin, next, after] = path
  const dx = next.x - origin.x
  const dy = next.y - origin.y
  const length = Math.hypot(dx, dy) || 1
  const isHorizontal = Math.abs(dx) >= Math.abs(dy)
  const { width, height } = cardinalityLabelSize(text)

  // Never travel past half the route when both ends carry a label, nor past
  // the first segment, so the label stays next to its own node.
  const total = path.slice(1).reduce((sum, point, index) =>
    sum + Math.hypot(point.x - path[index].x, point.y - path[index].y), 0)
  const desired = (isHorizontal ? width : height) / 2 + LABEL_NODE_GAP
  const along = Math.min(desired, length, path.length === 2 ? total / 2 : length)
  const x = origin.x + (dx / length) * along
  const y = origin.y + (dy / length) * along

  // -1 places the label above (horizontal) or left (vertical) of the line.
  let side: -1 | 1 = preferredSide ?? -1
  if (!preferredSide && after) {
    const turn = isHorizontal ? after.y - next.y : after.x - next.x
    if (turn !== 0) side = turn > 0 ? -1 : 1
  } else if (!preferredSide && !isHorizontal) {
    side = 1
  }
  if (isHorizontal) return { x, y: y + side * (height / 2 + LABEL_LINE_GAP) }
  return { x: x + side * (width / 2 + LABEL_LINE_GAP), y }
}

export function ConnectorEdge({
  sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, selected, id,
}: EdgeProps<ConnectorEdgeType>) {
  const recursiveOffset = data?.recursiveOffset ?? 0
  const source = offsetConnectionPoint(
    shiftAlongSide({ x: sourceX, y: sourceY }, sourcePosition, data?.sourceShift), sourcePosition, recursiveOffset, 'source')
  const target = offsetConnectionPoint(
    shiftAlongSide({ x: targetX, y: targetY }, targetPosition, data?.targetShift), targetPosition, recursiveOffset, 'target')
  const points = data?.straight ? [source, target] : orthogonalRoute(source, target, sourcePosition, targetPosition)
  const cardinality = data?.connectorKind === 'participant' && data.cardinality
    ? data.cardinalityPending ? '(?)' : cardinalityLabel(data.cardinality)
    : undefined
  const recursiveSide = recursiveOffset ? (recursiveOffset > 0 ? 1 : -1) : undefined
  const label = cardinality ? cardinalityLabelPosition(points, 'start', cardinality, recursiveSide) : undefined
  const targetCardinality = data?.connectorKind === 'participant' && data.targetCardinality
    ? data.cardinalityPending ? '(?)' : cardinalityLabel(data.targetCardinality)
    : undefined
  const targetLabel = targetCardinality ? cardinalityLabelPosition(points, 'end', targetCardinality) : undefined

  return (
    <>
      <BaseEdge
        id={id}
        path={routePath(points)}
        interactionWidth={24}
        className={`chen-connector-edge${selected || data?.selected ? ' is-selected' : ''}`}
      />
      {cardinality && label && (
        <EdgeLabelRenderer>
          <span
            className={`chen-cardinality-label nopan${data?.onCardinalityDoubleClick ? ' is-editable' : ''}`}
            style={{ transform: `translate(-50%, -50%) translate(${label.x}px,${label.y}px)` }}
            onDoubleClick={(event) => {
              event.stopPropagation()
              data?.onCardinalityDoubleClick?.()
            }}
          >
            {cardinality}
          </span>
        </EdgeLabelRenderer>
      )}
      {targetCardinality && targetLabel && (
        <EdgeLabelRenderer>
          <span
            className={`chen-cardinality-label nopan${data?.onCardinalityDoubleClick ? ' is-editable' : ''}`}
            style={{ transform: `translate(-50%, -50%) translate(${targetLabel.x}px,${targetLabel.y}px)` }}
            onDoubleClick={(event) => {
              event.stopPropagation()
              data?.onCardinalityDoubleClick?.()
            }}
          >
            {targetCardinality}
          </span>
        </EdgeLabelRenderer>
      )}
    </>
  )
}
