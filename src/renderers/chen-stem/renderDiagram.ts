import type { Edge, Node } from '@xyflow/react'
import type { Attribute, Cardinality, Diagram, Point, Relationship } from '../../domain/types'
import { generalizationLabel } from '../../domain/types'
import { GRID_SIZE } from '../../domain/layout'
import type { AttributeSide, DiagramNodeData, RenderedDiagram } from '../types'
import { positionForSide, staticHandleId } from './handles'
import { orthogonalRoute } from './ConnectorEdge'

/** Fixed dimensions and spacing follow the shared 24px rhythm. */
export const ENTITY_SIZE = { width: GRID_SIZE * 8, height: GRID_SIZE * 4 }
export const RELATION_SIZE = { width: GRID_SIZE * 4, height: GRID_SIZE * 4 }
export const ATTRIBUTE_SIZE = { width: GRID_SIZE * 8, height: GRID_SIZE }
export const GENERALIZATION_SIZE = { width: GRID_SIZE * 3, height: GRID_SIZE * 2 }
export const ATTRIBUTE_GAP = GRID_SIZE
export const COMPOUND_LEAD = GRID_SIZE * 2
/** Compound children get a little more breathing room than ordinary
 * attributes because their parent label sits at the center of the fan. */
export const COMPOUND_COMPONENT_GAP = GRID_SIZE * 5
export const COMPOUND_COMPONENT_DEPTH = GRID_SIZE * 2
export const TERMINAL_SIZE = 12
export const MAX_ENTITY_WIDTH = GRID_SIZE * 20
/** Keep the diamond tips on the same grid boundary as the node box. */
export const DIAMOND_INSET = 0

const displayCardinality = (
  participants: Array<{ cardinality: Cardinality }>,
  index: number,
  placement: Diagram['view']['cardinalityPlacement'],
) => placement === 'opposite-entity'
  ? participants[(index + 1) % participants.length]?.cardinality ?? participants[index].cardinality
  : participants[index].cardinality

// Semantic order is also the stable tie-break for automatic placement.
export const SIDES: readonly AttributeSide[] = ['north', 'south', 'east', 'west']

type OwnerKind = 'entity' | 'relationship'
export type OwnerGeometry = {
  kind: OwnerKind
  id: string
  position: Point
  width: number
  height: number
  attributes: Attribute[]
}

type ViewWithLayout = Diagram['view'] & {
  layoutMode?: 'structured' | 'freeform'
  attributeLayout?: Record<string, { side: AttributeSide } | AttributeSide>
}

type ProjectedAttribute = {
  attribute: Attribute
  geometry: AttributeGeometry
}

const nodeId = (kind: OwnerKind | 'generalization', id: string) => `${kind}:${id}`
export const attrNodeId = (kind: OwnerKind, ownerId: string, attributeId: string) =>
  `attribute:${kind}:${ownerId}:${attributeId}`

export function isDirectStrongWeakRelationship(diagram: Diagram, relationship: Relationship): boolean {
  if (relationship.participants.length !== 2) return false
  const [first, second] = relationship.participants
  if (first.entityId === second.entityId) return false
  const kinds = [
    diagram.entities.find((entity) => entity.id === first.entityId)?.kind,
    diagram.entities.find((entity) => entity.id === second.entityId)?.kind,
  ]
  return kinds.includes('strong') && kinds.includes('weak')
}

export const snapPoint = (point: Point, grid = GRID_SIZE): Point => ({
  x: Math.round(point.x / grid) * grid,
  y: Math.round(point.y / grid) * grid,
})

const roundUpToEvenGrid = (value: number) => Math.ceil(value / (GRID_SIZE * 2)) * GRID_SIZE * 2

/** Estimate text width without DOM measurement. This avoids React Flow
 * measurement/reprojection loops while still giving long entity names room. */
export function entityWidth(label: string, font: 'serif' | 'sans' = 'serif'): number {
  const textWidth = labelTextWidth(label, font)
  // Widths are whole pairs of grid cells so the centre, where participant
  // connectors leave the entity, always lies on the grid. Otherwise a
  // connector to an on-grid diamond needs a half-cell jog.
  const padded = roundUpToEvenGrid(textWidth + GRID_SIZE * 2)
  return Math.max(ENTITY_SIZE.width, Math.min(MAX_ENTITY_WIDTH, padded))
}

function center(position: Point, width: number, height: number): Point {
  return { x: position.x + width / 2, y: position.y + height / 2 }
}

export type PositionedBox = {
  position: Point
  width: number
  height: number
}

/** A hierarchy junction is derived from its entities, never positioned on its
 * own. Translating the entire hierarchy therefore translates the coverage
 * marker by the exact same delta. */
export function generalizationPosition(
  supertype: PositionedBox,
  subtypes: PositionedBox[],
  structured = false,
): Point {
  const supertypeCenter = center(supertype.position, supertype.width, supertype.height)
  const subtypeCenters = subtypes.map((subtype) => center(subtype.position, subtype.width, subtype.height))
  if (!subtypeCenters.length) return structured ? snapPoint(supertype.position) : { ...supertype.position }
  const subtypeCenter = subtypeCenters.reduce(
    (sum, point) => ({ x: sum.x + point.x, y: sum.y + point.y }),
    { x: 0, y: 0 },
  )
  subtypeCenter.x /= subtypeCenters.length
  subtypeCenter.y /= subtypeCenters.length
  const flowSide = sideFor(supertypeCenter, subtypeCenter)
  const vertical = flowSide === 'north' || flowSide === 'south'
  const midpoint = {
    x: (supertypeCenter.x + subtypeCenter.x) / 2,
    y: (supertypeCenter.y + subtypeCenter.y) / 2,
  }
  const position = {
    // Keep the junction on the supertype's centerline. Only its position
    // along the hierarchy's flow axis is derived from the subtype group.
    // This makes the trunk straight even when the subtype group is uneven.
    x: (vertical ? supertypeCenter.x : midpoint.x) - GENERALIZATION_SIZE.width / 2,
    y: (vertical ? midpoint.y : supertypeCenter.y) - GENERALIZATION_SIZE.height / 2,
  }
  if (!structured) return position
  const snapped = snapPoint(position)
  return {
    // Snapping the cross-axis coordinate would introduce a visible elbow
    // whenever an entity or junction has a half-grid center.
    x: vertical ? position.x : snapped.x,
    y: vertical ? snapped.y : position.y,
  }
}

export function sideFor(from: Point, to: Point): AttributeSide {
  const dx = to.x - from.x
  const dy = to.y - from.y
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'east' : 'west'
  return dy >= 0 ? 'south' : 'north'
}

export function oppositeSide(side: AttributeSide): AttributeSide {
  return side === 'north' ? 'south' : side === 'east' ? 'west' : side === 'south' ? 'north' : 'east'
}

const selectedFor = (selectedId: string | undefined, id: string) =>
  selectedId === id
  || selectedId === nodeId('entity', id)
  || selectedId === nodeId('relationship', id)
  || selectedId === nodeId('generalization', id)

const sideAssignment = (value: unknown): AttributeSide | undefined => {
  if (typeof value === 'string' && SIDES.includes(value as AttributeSide)) return value as AttributeSide
  if (value && typeof value === 'object' && 'side' in value) {
    const side = (value as { side?: unknown }).side
    if (typeof side === 'string' && SIDES.includes(side as AttributeSide)) return side as AttributeSide
  }
  return undefined
}

/** Pick sides in two passes. Existing assignments remain stable while their
 * side is clear, but a participant connector is a hard blocker when there is
 * another side available. This is important after a relationship is moved:
 * the connector can change sides without changing the attribute metadata. */
export function allocateAttributeSides(
  attributes: Attribute[],
  assignments: Record<string, unknown> = {},
  occupiedSides: Partial<Record<AttributeSide, number>> = {},
): Record<string, AttributeSide> {
  const counts: Record<AttributeSide, number> = { north: 0, east: 0, south: 0, west: 0 }
  const result: Record<string, AttributeSide> = {}

  // Preserve clear assignments first. Attributes whose old side is now used
  // by a relationship are intentionally left for the second pass.
  attributes.forEach((attribute) => {
    const assigned = sideAssignment(assignments[attribute.id])
    if (assigned && !(occupiedSides[assigned] ?? 0)) {
      result[attribute.id] = assigned
      counts[assigned] += 1
    }
  })

  attributes.forEach((attribute) => {
    if (result[attribute.id]) return
    const assigned = sideAssignment(assignments[attribute.id])
    const side = SIDES.reduce((best, candidate) => {
      const candidateOccupied = occupiedSides[candidate] ?? 0
      const bestOccupied = occupiedSides[best] ?? 0
      // Keep connectors and attribute stems on separate sides whenever the
      // four sides make that possible. If all sides are occupied, the
      // connector count still gives the least crowded side the preference.
      const candidateScore = counts[candidate]
        + (candidateOccupied ? 1000 + candidateOccupied * 10 : 0)
        + (assigned === candidate ? 0.25 : 0)
      const bestScore = counts[best]
        + (bestOccupied ? 1000 + bestOccupied * 10 : 0)
        + (assigned === best ? 0.25 : 0)
      return candidateScore < bestScore ? candidate : best
    }, SIDES[0])
    result[attribute.id] = side
    counts[side] += 1
  })
  return result
}

/** Distribute attachment points across the usable side. When enough grid
 * slots exist every point is exactly on-grid; dense one-side assignments fall
 * back to even half-grid-margined spacing without collapsing coordinates. */
export function distributedSlots(ownerSize: number, count: number): number[] {
  if (count <= 0) return []
  if (count === 1) return [Math.round(ownerSize / (GRID_SIZE * 2)) * GRID_SIZE]

  const firstUnit = 1
  const lastUnit = Math.max(firstUnit, Math.floor(ownerSize / GRID_SIZE) - 1)
  const gridCapacity = lastUnit - firstUnit + 1
  if (count <= gridCapacity) {
    return Array.from({ length: count }, (_, index) => {
      const unit = firstUnit + Math.round(index * (lastUnit - firstUnit) / (count - 1))
      return unit * GRID_SIZE
    })
  }

  const margin = TERMINAL_SIZE / 2
  const usable = Math.max(0, ownerSize - margin * 2)
  return Array.from({ length: count }, (_, index) => margin + index * usable / (count - 1))
}

/** Exact visible owner boundary for an attribute stem. Relationship points
 * lie on the SVG polygon, rather than the surrounding 96px layout square. */
export function ownerBoundaryPoint(owner: OwnerGeometry, side: AttributeSide, slot: number): Point {
  if (owner.kind === 'entity') {
    if (side === 'north') return { x: owner.position.x + slot, y: owner.position.y }
    if (side === 'south') return { x: owner.position.x + slot, y: owner.position.y + owner.height }
    if (side === 'east') return { x: owner.position.x + owner.width, y: owner.position.y + slot }
    return { x: owner.position.x, y: owner.position.y + slot }
  }

  const cx = owner.width / 2
  const cy = owner.height / 2
  const horizontalSlope = (cy - DIAMOND_INSET) / (cx - DIAMOND_INSET)
  const verticalSlope = (cx - DIAMOND_INSET) / (cy - DIAMOND_INSET)
  if (side === 'north') {
    return {
      x: owner.position.x + slot,
      y: owner.position.y + DIAMOND_INSET + Math.abs(slot - cx) * horizontalSlope,
    }
  }
  if (side === 'south') {
    return {
      x: owner.position.x + slot,
      y: owner.position.y + owner.height - DIAMOND_INSET - Math.abs(slot - cx) * horizontalSlope,
    }
  }
  if (side === 'east') {
    return {
      x: owner.position.x + owner.width - DIAMOND_INSET - Math.abs(slot - cy) * verticalSlope,
      y: owner.position.y + slot,
    }
  }
  return {
    x: owner.position.x + DIAMOND_INSET + Math.abs(slot - cy) * verticalSlope,
    y: owner.position.y + slot,
  }
}

/** Which way an attribute label runs from its terminal. On north/south
 * sides `start` runs left and `end` runs right; `center` keeps the label
 * centered beyond the terminal. East/west labels always run outward. */
export type AttributeLabelDirection = 'start' | 'center' | 'end'

export type AttributeGeometry = {
  position: Point
  side: AttributeSide
  /** Lane whose label/terminal styling the node uses. Differs from `side`
   * for north/south labels that run sideways beside their terminal. */
  labelSide: AttributeSide
  slot: number
  step: number
  terminal: Point
  attachment: Point
}

/** Rows of the stepped north/south stack an attribute occupies above its
 * own terminal: a fork and its label need two, a compound fan needs five. */
export const attributeRowCost = (attribute: Attribute) =>
  attribute.components?.length ? 5 : attribute.multivalued ? 2 : 1

/** How a north/south side stacks its attributes: a pyramid whose labels run
 * outward from the middle, or a staircase whose labels all run toward the
 * start (left) or end (right). Collision avoidance may pick a staircase. */
export type AttributeStacking = 'pyramid' | 'start' | 'end'

export type AttributeArrangement = {
  sides: Record<string, AttributeSide>
  stacking: { north: AttributeStacking; south: AttributeStacking }
}

const PYRAMIDS: AttributeArrangement['stacking'] = { north: 'pyramid', south: 'pyramid' }

/** Stack north/south attributes as a pyramid: outer attributes sit closest
 * to the owner and every step inward rises above the rows beside it. Labels
 * run outward, beside their own terminal, so a long name only passes over
 * stems that end below it and never across a neighbour's connector. */
export function steppedAttributeLayout(
  costs: number[],
  stacking: AttributeStacking = 'pyramid',
): Array<{ step: number; label: AttributeLabelDirection }> {
  const middle = (costs.length - 1) / 2
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
  return costs.map((_, index) => {
    const before = sum(costs.slice(0, index))
    const after = sum(costs.slice(index + 1))
    // Staircases: every label runs the same way, so each step must rise
    // above all the stems its label passes over.
    if (stacking === 'start') return { step: before, label: 'start' }
    if (stacking === 'end') return { step: after, label: 'end' }
    if (index < middle) return { step: before, label: 'start' }
    if (index > middle) return { step: after, label: 'end' }
    return { step: Math.max(before, after), label: 'center' }
  })
}

/** Pure geometry for a renderer-managed attribute. The terminal and visible
 * owner boundary share an axis, so the stem is always a straight H/V line. */
export function attributeGeometry(
  owner: OwnerGeometry,
  side: AttributeSide,
  sideIndex: number,
  sideCount = Math.max(1, sideIndex + 1),
  layout: { step: number; label: AttributeLabelDirection } = { step: sideIndex, label: 'center' },
): AttributeGeometry {
  const ownerSize = side === 'north' || side === 'south' ? owner.width : owner.height
  const slot = distributedSlots(ownerSize, sideCount)[sideIndex]
  const step = layout.step
  const attachment = ownerBoundaryPoint(owner, side, slot)
  let terminal: Point
  let position: Point
  let labelSide: AttributeSide = side
  if (side === 'north' || side === 'south') {
    terminal = side === 'north'
      ? { x: attachment.x, y: attachment.y - ATTRIBUTE_GAP - step * GRID_SIZE }
      : { x: attachment.x, y: attachment.y + ATTRIBUTE_GAP + step * GRID_SIZE }
    if (layout.label === 'start') {
      labelSide = 'west'
      position = { x: terminal.x - ATTRIBUTE_SIZE.width + TERMINAL_SIZE / 2, y: terminal.y - ATTRIBUTE_SIZE.height / 2 }
    } else if (layout.label === 'end') {
      labelSide = 'east'
      position = { x: terminal.x - TERMINAL_SIZE / 2, y: terminal.y - ATTRIBUTE_SIZE.height / 2 }
    } else if (side === 'north') {
      position = { x: terminal.x - ATTRIBUTE_SIZE.width / 2, y: terminal.y - ATTRIBUTE_SIZE.height + TERMINAL_SIZE / 2 }
    } else {
      position = { x: terminal.x - ATTRIBUTE_SIZE.width / 2, y: terminal.y - TERMINAL_SIZE / 2 }
    }
  } else if (side === 'east') {
    terminal = { x: attachment.x + ATTRIBUTE_GAP, y: attachment.y }
    position = { x: terminal.x - TERMINAL_SIZE / 2, y: terminal.y - ATTRIBUTE_SIZE.height / 2 }
  } else {
    terminal = { x: attachment.x - ATTRIBUTE_GAP, y: attachment.y }
    position = { x: terminal.x - ATTRIBUTE_SIZE.width + TERMINAL_SIZE / 2, y: terminal.y - ATTRIBUTE_SIZE.height / 2 }
  }
  return { position, side, labelSide, slot, step, terminal, attachment }
}

const handleId = (side: AttributeSide, attributeId: string) => `source-${side}-${attributeId}`

export function ownerAttributeGeometries(
  owner: OwnerGeometry,
  assignments: Record<string, AttributeSide>,
  stacking: AttributeArrangement['stacking'] = PYRAMIDS,
): ProjectedAttribute[] {
  const bySide: Record<AttributeSide, Attribute[]> = { north: [], east: [], south: [], west: [] }
  owner.attributes.forEach((attribute) => { bySide[assignments[attribute.id]].push(attribute) })
  const layouts = {
    north: steppedAttributeLayout(bySide.north.map(attributeRowCost), stacking.north),
    south: steppedAttributeLayout(bySide.south.map(attributeRowCost), stacking.south),
  }
  const indices: Record<AttributeSide, number> = { north: 0, east: 0, south: 0, west: 0 }
  return owner.attributes.map((attribute) => {
    const side = assignments[attribute.id]
    const index = indices[side]++
    const stepped = side === 'north' || side === 'south' ? layouts[side][index] : undefined
    // Compound fans stay centred on their parent; only their row changes.
    const layout = stepped && attribute.components?.length ? { ...stepped, label: 'center' as const } : stepped
    const geometry = attributeGeometry(owner, side, index, bySide[side].length, layout)
    if (!attribute.components?.length) return { attribute, geometry }
    const extension = COMPOUND_LEAD - ATTRIBUTE_GAP
    const delta = side === 'east' ? { x: extension, y: 0 }
      : side === 'west' ? { x: -extension, y: 0 }
        : side === 'north' ? { x: 0, y: -extension }
          : { x: 0, y: extension }
    return {
      attribute,
      geometry: {
        ...geometry,
        terminal: { x: geometry.terminal.x + delta.x, y: geometry.terminal.y + delta.y },
        position: { x: geometry.position.x + delta.x, y: geometry.position.y + delta.y },
      },
    }
  })
}

function handlesFor(owner: OwnerGeometry, projected: ProjectedAttribute[]) {
  return projected.map(({ attribute, geometry }) => ({
    id: attribute.id,
    side: geometry.side,
    offset: geometry.slot,
    x: geometry.attachment.x - owner.position.x,
    y: geometry.attachment.y - owner.position.y,
  }))
}

function ownerAttributes(
  owner: OwnerGeometry,
  selectedId: string | undefined,
  projected: ProjectedAttribute[],
  nodes: Node<DiagramNodeData>[],
  edges: Edge[],
) {
  projected.forEach(({ attribute, geometry }) => {
    const side = geometry.side
    const id = attrNodeId(owner.kind, owner.id, attribute.id)
    nodes.push({
      id,
      type: 'attribute',
      position: geometry.position,
      width: ATTRIBUTE_SIZE.width,
      height: ATTRIBUTE_SIZE.height,
      draggable: false,
      selectable: false,
      data: {
        semanticId: attribute.id,
        kind: 'attribute',
        label: attribute.name,
        selected: false,
        key: attribute.key,
        multivalued: Boolean(attribute.multivalued),
        ownerId: owner.id,
        ownerKind: owner.kind,
        ownerType: owner.kind,
        side,
        lane: side,
        labelSide: geometry.labelSide,
        step: geometry.step,
        terminal: geometry.terminal,
        attachment: geometry.attachment,
        hasComponents: Boolean(attribute.components?.length),
      },
    })
    edges.push({
      id: `attribute-edge:${owner.kind}:${owner.id}:${attribute.id}`,
      type: 'connector',
      source: nodeId(owner.kind, owner.id),
      target: id,
      sourceHandle: handleId(side, attribute.id),
      targetHandle: 'target-terminal',
      selectable: false,
      data: { connectorKind: 'attribute', side, lane: side, sourceKind: owner.kind, selected: selectedFor(selectedId, owner.id) },
    })

    const components = attribute.components ?? []
    const terminals = componentTerminals(side, geometry.terminal, components.length)
    components.forEach((component, componentIndex) => {
      const terminal = terminals[componentIndex]
      const position = side === 'east'
        ? { x: terminal.x - TERMINAL_SIZE / 2, y: terminal.y - ATTRIBUTE_SIZE.height / 2 }
        : side === 'west'
          ? { x: terminal.x - ATTRIBUTE_SIZE.width + TERMINAL_SIZE / 2, y: terminal.y - ATTRIBUTE_SIZE.height / 2 }
          : side === 'north'
            ? { x: terminal.x - ATTRIBUTE_SIZE.width / 2, y: terminal.y - ATTRIBUTE_SIZE.height + TERMINAL_SIZE / 2 }
            : { x: terminal.x - ATTRIBUTE_SIZE.width / 2, y: terminal.y - TERMINAL_SIZE / 2 }
      const componentId = attrNodeId(owner.kind, owner.id, component.id)
      nodes.push({
        id: componentId,
        type: 'attribute',
        position,
        width: ATTRIBUTE_SIZE.width,
        height: ATTRIBUTE_SIZE.height,
        draggable: false,
        selectable: false,
        data: {
          semanticId: component.id,
          kind: 'attribute',
          label: component.name,
          selected: false,
          key: component.key,
          ownerId: owner.id,
          ownerKind: owner.kind,
          ownerType: owner.kind,
          side,
          lane: side,
          terminal,
          compoundComponent: true,
        },
      })
      edges.push({
        id: `component-edge:${owner.kind}:${owner.id}:${attribute.id}:${component.id}`,
        type: 'connector',
        source: id,
        target: componentId,
        sourceHandle: 'source-components',
        targetHandle: 'target-terminal',
        selectable: false,
        data: { connectorKind: 'attribute', side, lane: side, sourceKind: owner.kind, straight: true },
      })
    })
  })
}

type ConnectionMap = Map<string, Partial<Record<AttributeSide, number>>>
type Rect = { x: number; y: number; width: number; height: number }

const intersects = (left: Rect, right: Rect) =>
  left.x < right.x + right.width
  && left.x + left.width > right.x
  && left.y < right.y + right.height
  && left.y + left.height > right.y

const ownerRect = (owner: OwnerGeometry): Rect => ({
  x: owner.position.x,
  y: owner.position.y,
  width: owner.width,
  height: owner.height,
})

function connectionSides(
  diagram: Diagram,
  entityPositions: Map<string, Point>,
  relationshipPositions: Map<string, Point>,
  generalizationPositions: Map<string, Point>,
  entityWidths: Map<string, number>,
): ConnectionMap {
  const result: ConnectionMap = new Map()
  const generalizations = diagram.generalizations ?? []
  const increment = (id: string, side: AttributeSide) => {
    const current = result.get(id) ?? {}
    current[side] = (current[side] ?? 0) + 1
    result.set(id, current)
  }
  diagram.relationships.forEach((relationship) => {
    if (isDirectStrongWeakRelationship(diagram, relationship)) {
      const [first, second] = relationship.participants
      const firstPosition = entityPositions.get(first.entityId)
      const secondPosition = entityPositions.get(second.entityId)
      const firstWidth = entityWidths.get(first.entityId)
      const secondWidth = entityWidths.get(second.entityId)
      if (!firstPosition || !secondPosition || !firstWidth || !secondWidth) return
      increment(first.entityId, sideFor(center(firstPosition, firstWidth, ENTITY_SIZE.height), center(secondPosition, secondWidth, ENTITY_SIZE.height)))
      increment(second.entityId, sideFor(center(secondPosition, secondWidth, ENTITY_SIZE.height), center(firstPosition, firstWidth, ENTITY_SIZE.height)))
      return
    }
    const relationshipPosition = relationshipPositions.get(relationship.id)
    if (!relationshipPosition) return
    const relationshipCenter = center(relationshipPosition, RELATION_SIZE.width, RELATION_SIZE.height)
    relationship.participants.forEach((participant) => {
      const entityPosition = entityPositions.get(participant.entityId)
      const width = entityWidths.get(participant.entityId)
      if (!entityPosition || !width) return
      const entityCenter = center(entityPosition, width, ENTITY_SIZE.height)
      const entitySide = sideFor(entityCenter, relationshipCenter)
      increment(participant.entityId, entitySide)
      increment(relationship.id, oppositeSide(entitySide))
    })
  })
  generalizations.forEach((generalization) => {
    const generalizationPosition = generalizationPositions.get(generalization.id)
    const supertypePosition = entityPositions.get(generalization.supertypeId)
    const supertypeWidth = entityWidths.get(generalization.supertypeId)
    if (!generalizationPosition || !supertypePosition || !supertypeWidth) return
    const generalizationCenter = center(generalizationPosition, GENERALIZATION_SIZE.width, GENERALIZATION_SIZE.height)
    const supertypeCenter = center(supertypePosition, supertypeWidth, ENTITY_SIZE.height)
    const flowSide = sideFor(supertypeCenter, generalizationCenter)
    increment(generalization.supertypeId, flowSide)
    generalization.subtypeIds.forEach((subtypeId) => {
      const subtypePosition = entityPositions.get(subtypeId)
      const subtypeWidth = entityWidths.get(subtypeId)
      if (!subtypePosition || !subtypeWidth) return
      increment(subtypeId, oppositeSide(flowSide))
    })
  })
  return result
}

function blockedSidesByNearbyOwners(owners: OwnerGeometry[]): ConnectionMap {
  const result: ConnectionMap = new Map()
  owners.forEach((owner) => {
    const counts: Partial<Record<AttributeSide, number>> = {}
    SIDES.forEach((side) => {
      const geometry = attributeGeometry(owner, side, 0, 1)
      const area: Rect = {
        x: geometry.position.x,
        y: geometry.position.y,
        width: ATTRIBUTE_SIZE.width,
        height: ATTRIBUTE_SIZE.height,
      }
      const collisions = owners.reduce((sum, other) => {
        if (other.id === owner.id) return sum
        return intersects(area, ownerRect(other)) ? sum + 1 : sum
      }, 0)
      if (collisions > 0) counts[side] = collisions
    })
    if (Object.keys(counts).length > 0) result.set(owner.id, counts)
  })
  return result
}

// ---------------------------------------------------------------------------
// Attribute collision avoidance
//
// Side allocation above only knows which sides carry connectors and whether
// a single attribute box would land on a neighbouring owner. It cannot see
// the labels of neighbouring owners, nor connectors that pass near an owner
// without touching it. The pass below estimates every attribute's visible
// footprint (label, stem, fork, compound fan) and moves individual
// attributes to another side when that removes collisions. It is still a
// pure projection: nothing here is persisted.

type Segment = { from: Point; to: Point }
type Footprint = { labels: Rect[]; segments: Segment[] }

/** Estimated label width at the 15px diagram font. Shared with entity
 * sizing so both stay consistent. */
export function labelTextWidth(label: string, font: 'serif' | 'sans' = 'serif'): number {
  return Array.from(label.trim() || 'Sin nombre').reduce((sum, character) => {
    if (/\s/.test(character)) return sum + 5
    if (/[MW@#%&]/.test(character)) return sum + (font === 'serif' ? 13 : 12)
    if (/[ilI1|.,'`]/.test(character)) return sum + (font === 'serif' ? 5.5 : 5)
    if (/[A-ZÁÉÍÓÚÜÑ]/.test(character)) return sum + (font === 'serif' ? 9.5 : 9)
    return sum + (font === 'serif' ? 8.5 : 8)
  }, 0)
}

const LABEL_HEIGHT = 18
const SIDE_LABEL_MAX = ATTRIBUTE_SIZE.width - 20

const rectAround = (cx: number, cy: number, width: number, height: number): Rect =>
  ({ x: cx - width / 2, y: cy - height / 2, width, height })

/** Label box of a plain or multivalued attribute, relative to its terminal.
 * Mirrors the offsets in chen.css. */
function plainLabelRect(
  terminal: Point,
  side: AttributeSide,
  labelSide: AttributeSide,
  multivalued: boolean,
  textWidth: number,
): Rect {
  const sideways = side !== labelSide
  if (labelSide === 'east' || labelSide === 'west') {
    const width = Math.min(SIDE_LABEL_MAX, textWidth)
    const inset = multivalued ? (sideways ? 26 : 48) : 14
    const cy = sideways && multivalued ? terminal.y + (side === 'north' ? -24 : 24) : terminal.y
    const left = labelSide === 'east' ? terminal.x + inset : terminal.x - inset - width
    return { x: left, y: cy - LABEL_HEIGHT / 2, width, height: LABEL_HEIGHT }
  }
  const width = Math.min(ATTRIBUTE_SIZE.width, textWidth)
  const distance = multivalued ? 55 : 21
  const cy = side === 'north' ? terminal.y - distance : terminal.y + distance
  return rectAround(terminal.x, cy, width, LABEL_HEIGHT)
}

const outward = (side: AttributeSide): Point =>
  side === 'north' ? { x: 0, y: -1 } : side === 'south' ? { x: 0, y: 1 } : side === 'east' ? { x: 1, y: 0 } : { x: -1, y: 0 }

/** Component terminals of a compound attribute fan. */
export function componentTerminals(side: AttributeSide, parent: Point, count: number): Point[] {
  const middle = (count - 1) / 2
  return Array.from({ length: count }, (_, index) => {
    const spread = (index - middle) * COMPOUND_COMPONENT_GAP
    const distance = COMPOUND_COMPONENT_DEPTH
    return side === 'east'
      ? { x: parent.x + distance, y: parent.y + spread }
      : side === 'west'
        ? { x: parent.x - distance, y: parent.y + spread }
        : side === 'north'
          ? { x: parent.x + spread, y: parent.y - distance }
          : { x: parent.x + spread, y: parent.y + distance }
  })
}

function attributeFootprint(
  { attribute, geometry }: ProjectedAttribute,
  font: 'serif' | 'sans',
): Footprint {
  const { side, labelSide, terminal, attachment } = geometry
  const labels: Rect[] = []
  const segments: Segment[] = [{ from: attachment, to: terminal }]
  const components = attribute.components ?? []
  const textWidth = labelTextWidth(attribute.name, font)
  if (components.length) {
    labels.push(rectAround(terminal.x, terminal.y, Math.min(256, textWidth) + 8, LABEL_HEIGHT + 2))
    componentTerminals(side, terminal, components.length).forEach((point, index) => {
      segments.push({ from: terminal, to: point })
      const width = labelTextWidth(components[index].name, font)
      labels.push(plainLabelRect(point, side, side, false, Math.min(256, width) + 8))
    })
    return { labels, segments }
  }
  labels.push(plainLabelRect(terminal, side, labelSide, Boolean(attribute.multivalued), textWidth))
  if (attribute.multivalued) {
    const direction = outward(side)
    const tip = { x: terminal.x + direction.x * 38, y: terminal.y + direction.y * 38 }
    const across = { x: direction.y * 15, y: direction.x * 15 }
    segments.push(
      { from: terminal, to: { x: tip.x + across.x, y: tip.y + across.y } },
      { from: terminal, to: tip },
      { from: terminal, to: { x: tip.x - across.x, y: tip.y - across.y } },
    )
  }
  return { labels, segments }
}

const rectsOverlap = (left: Rect, right: Rect) => intersects(left, right)

/** Liang–Barsky clip; true when the segment passes through the rect's
 * interior (touching an edge does not count). */
function segmentHitsRect({ from, to }: Segment, rect: Rect): boolean {
  const inset = 0.5
  const left = rect.x + inset
  const right = rect.x + rect.width - inset
  const top = rect.y + inset
  const bottom = rect.y + rect.height - inset
  if (right <= left || bottom <= top) return false
  const dx = to.x - from.x
  const dy = to.y - from.y
  let t0 = 0
  let t1 = 1
  const checks: Array<[number, number]> = [
    [-dx, from.x - left], [dx, right - from.x], [-dy, from.y - top], [dy, bottom - from.y],
  ]
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return false
    } else {
      const t = q / p
      if (p < 0) t0 = Math.max(t0, t)
      else t1 = Math.min(t1, t)
      if (t0 > t1) return false
    }
  }
  return true
}

type SceneShape = { id: string; rect: Rect; diamond?: boolean }

const diamondEdges = ({ x, y, width, height }: Rect): Segment[] => {
  const top = { x: x + width / 2, y }
  const right = { x: x + width, y: y + height / 2 }
  const bottom = { x: x + width / 2, y: y + height }
  const left = { x, y: y + height / 2 }
  return [{ from: top, to: right }, { from: right, to: bottom }, { from: bottom, to: left }, { from: left, to: top }]
}

/** A diamond's inscribed square: everything inside it is inside the shape. */
const diamondCore = ({ x, y, width, height }: Rect): Rect =>
  ({ x: x + width / 4, y: y + height / 4, width: width / 2, height: height / 2 })

const shapeHitsRect = (shape: SceneShape, rect: Rect) => shape.diamond
  ? rectsOverlap(diamondCore(shape.rect), rect) || diamondEdges(shape.rect).some((edge) => segmentHitsRect(edge, rect))
  : rectsOverlap(shape.rect, rect)

const shapeHitsSegment = (shape: SceneShape, segment: Segment) =>
  segmentHitsRect(segment, shape.diamond ? diamondCore(shape.rect) : shape.rect)

export type CollisionScene = {
  /** Entity, relationship and hierarchy boxes. */
  shapes: SceneShape[]
  /** Connectors between entities, relationships and hierarchies. */
  connectors: Segment[]
}

const shiftSegment = (segment: Segment, by: number): Segment => {
  // Ignore the first/last pixel so a stem never "hits" the owner it
  // starts from merely by touching its boundary.
  const dx = segment.to.x - segment.from.x
  const dy = segment.to.y - segment.from.y
  const length = Math.hypot(dx, dy) || 1
  const ux = (dx / length) * by
  const uy = (dy / length) * by
  return { from: { x: segment.from.x + ux, y: segment.from.y + uy }, to: { x: segment.to.x - ux, y: segment.to.y - uy } }
}

type OwnerFootprints = { id: string; footprints: Footprint[] }

/** Count collisions between one owner's footprints and everything else,
 * and report which other owners those collisions involve. */
function ownerCollisions(
  ownerId: string,
  footprints: Footprint[],
  scene: CollisionScene,
  others: OwnerFootprints[],
): { count: number; partners: Set<string> } {
  let count = 0
  const partners = new Set<string>()
  const blame = (id: string) => { count += 1; partners.add(id) }
  const stems = footprints.flatMap((footprint) => footprint.segments.map((segment) => shiftSegment(segment, 1)))
  footprints.forEach((footprint, index) => {
    footprint.labels.forEach((label) => {
      scene.shapes.forEach((shape) => { if (shapeHitsRect(shape, label)) count += 1 })
      scene.connectors.forEach((segment) => { if (segmentHitsRect(segment, label)) count += 1 })
      others.forEach((other) => other.footprints.forEach((footprintOfOther) => {
        footprintOfOther.labels.forEach((rect) => { if (rectsOverlap(label, rect)) blame(other.id) })
        footprintOfOther.segments.forEach((segment) => {
          if (segmentHitsRect(shiftSegment(segment, 1), label)) blame(other.id)
        })
      }))
      // The owner's own attributes must not collide with each other either.
      footprints.forEach((sibling, siblingIndex) => {
        if (siblingIndex === index) return
        sibling.labels.forEach((rect) => { if (siblingIndex > index && rectsOverlap(label, rect)) count += 1 })
        sibling.segments.forEach((segment) => { if (segmentHitsRect(shiftSegment(segment, 1), label)) count += 1 })
      })
    })
  })
  stems.forEach((stem) => {
    scene.shapes.forEach((shape) => { if (shape.id !== ownerId && shapeHitsSegment(shape, stem)) count += 1 })
    others.forEach((other) => other.footprints.forEach((footprintOfOther) => footprintOfOther.labels.forEach((rect) => {
      if (segmentHitsRect(stem, rect)) blame(other.id)
    })))
  })
  return { count, partners }
}

type OwnerPlan = {
  owner: OwnerGeometry
  sides: Record<string, AttributeSide>
  connectorSides: Partial<Record<AttributeSide, number>>
}

type Evaluation = { collisions: number; total: number; partners: Set<string> }

/** Move attributes between sides, or restack a north/south side, while
 * that strictly reduces collisions. A side that carries a connector, any
 * change from the allocated side and a staircase instead of the pyramid
 * carry small penalties so stable, conventional layouts win ties.
 *
 * When no single change helps an owner, a change that merely trades its
 * collision for one with a neighbouring owner is tried together with that
 * neighbour's best response, and kept when the pair improves. */
export function resolveAttributeCollisions(
  plans: OwnerPlan[],
  scene: CollisionScene,
  font: 'serif' | 'sans' = 'serif',
): Map<string, AttributeArrangement> {
  const byId = new Map(plans.map((plan) => [plan.owner.id, plan]))
  const arrangements = new Map<string, AttributeArrangement>(plans.map((plan) =>
    [plan.owner.id, { sides: { ...plan.sides }, stacking: PYRAMIDS }]))
  const footprintsFor = (plan: OwnerPlan, arrangement: AttributeArrangement) =>
    ownerAttributeGeometries(plan.owner, arrangement.sides, arrangement.stacking)
      .map((projected) => attributeFootprint(projected, font))
  const current = new Map(plans.map((plan) => [plan.owner.id, footprintsFor(plan, arrangements.get(plan.owner.id)!)]))
  const othersOf = (id: string): OwnerFootprints[] => plans.flatMap((plan) =>
    plan.owner.id === id ? [] : [{ id: plan.owner.id, footprints: current.get(plan.owner.id)! }])
  const evaluate = (plan: OwnerPlan, arrangement: AttributeArrangement, footprints: Footprint[]): Evaluation => {
    const { count, partners } = ownerCollisions(plan.owner.id, footprints, scene, othersOf(plan.owner.id))
    const penalties = plan.owner.attributes.reduce((sum, attribute) => {
      const side = arrangement.sides[attribute.id]
      return sum
        + ((plan.connectorSides[side] ?? 0) ? 0.6 : 0)
        + (side !== plan.sides[attribute.id] ? 0.05 : 0)
    }, 0)
      + (arrangement.stacking.north === 'pyramid' ? 0 : 0.02)
      + (arrangement.stacking.south === 'pyramid' ? 0 : 0.02)
    return { collisions: count, total: count + penalties, partners }
  }
  const STACKINGS: AttributeStacking[] = ['pyramid', 'start', 'end']
  const candidatesFor = (plan: OwnerPlan, arrangement: AttributeArrangement): AttributeArrangement[] => [
    ...(['north', 'south'] as const).flatMap((side) => STACKINGS
      .filter((stacking) => arrangement.stacking[side] !== stacking)
      .map((stacking) => ({ ...arrangement, stacking: { ...arrangement.stacking, [side]: stacking } }))),
    ...plan.owner.attributes.flatMap((attribute) => SIDES
      .filter((side) => arrangement.sides[attribute.id] !== side)
      .map((side) => ({ ...arrangement, sides: { ...arrangement.sides, [attribute.id]: side } }))),
  ]
  const apply = (id: string, arrangement: AttributeArrangement, footprints: Footprint[]) => {
    arrangements.set(id, arrangement)
    current.set(id, footprints)
  }
  const evaluateCurrent = (plan: OwnerPlan) =>
    evaluate(plan, arrangements.get(plan.owner.id)!, current.get(plan.owner.id)!)

  /** Greedy hill-climb of one owner; returns whether anything changed. */
  const improve = (plan: OwnerPlan): boolean => {
    let changed = false
    let best = evaluateCurrent(plan)
    let improved = true
    while (improved && best.collisions > 0) {
      improved = false
      for (const trial of candidatesFor(plan, arrangements.get(plan.owner.id)!)) {
        const footprints = footprintsFor(plan, trial)
        const candidate = evaluate(plan, trial, footprints)
        if (candidate.total < best.total - 1e-9 && candidate.collisions <= best.collisions) {
          apply(plan.owner.id, trial, footprints)
          best = candidate
          improved = true
          changed = true
          if (best.collisions === 0) break
        }
      }
    }
    return changed
  }

  /** Try trades: accept a tie for this owner when its new partners can then
   * rearrange so the owner and those partners collide less overall. */
  const trade = (plan: OwnerPlan): boolean => {
    const before = evaluateCurrent(plan)
    if (before.collisions === 0) return false
    for (const trial of candidatesFor(plan, arrangements.get(plan.owner.id)!)) {
      const footprints = footprintsFor(plan, trial)
      const candidate = evaluate(plan, trial, footprints)
      if (candidate.collisions > before.collisions || candidate.partners.size === 0) continue
      const involved = [...new Set([...before.partners, ...candidate.partners])]
        .map((id) => byId.get(id)).filter((partner): partner is OwnerPlan => Boolean(partner))
      const saved = new Map([plan, ...involved].map((owner) => [owner.owner.id, {
        arrangement: arrangements.get(owner.owner.id)!, footprints: current.get(owner.owner.id)!,
      }]))
      const sum = () => [plan, ...involved].reduce((total, owner) => total + evaluateCurrent(owner).collisions, 0)
      const baseline = sum()
      apply(plan.owner.id, trial, footprints)
      involved.forEach((partner) => improve(partner))
      improve(plan)
      if (sum() < baseline) return true
      saved.forEach((state, id) => apply(id, state.arrangement, state.footprints))
    }
    return false
  }

  for (let pass = 0; pass < 3; pass += 1) {
    let changed = false
    plans.forEach((plan) => { if (plan.owner.attributes.length && improve(plan)) changed = true })
    plans.forEach((plan) => { if (plan.owner.attributes.length && trade(plan)) changed = true })
    if (!changed) break
  }
  return arrangements
}

const arrangementCache = new WeakMap<Diagram, Map<string, AttributeArrangement>>()

/** Shapes and connector routes that attribute labels must stay clear of.
 * Routes mirror the participant/hierarchy edges emitted by renderDiagram. */
function collisionScene(
  diagram: Diagram,
  entityPositions: Map<string, Point>,
  relationshipPositions: Map<string, Point>,
  generalizationPositions: Map<string, Point>,
  entityWidths: Map<string, number>,
): CollisionScene {
  const entityBox = (id: string): Rect | undefined => {
    const position = entityPositions.get(id)
    const width = entityWidths.get(id)
    return position && width ? { x: position.x, y: position.y, width, height: ENTITY_SIZE.height } : undefined
  }
  const boxOf = (position: Point, size: { width: number; height: number }): Rect => ({ ...position, ...size })
  const sidePoint = (rect: Rect, side: AttributeSide): Point => side === 'north'
    ? { x: rect.x + rect.width / 2, y: rect.y }
    : side === 'south'
      ? { x: rect.x + rect.width / 2, y: rect.y + rect.height }
      : side === 'east'
        ? { x: rect.x + rect.width, y: rect.y + rect.height / 2 }
        : { x: rect.x, y: rect.y + rect.height / 2 }
  const rectCenter = (rect: Rect) => center({ x: rect.x, y: rect.y }, rect.width, rect.height)
  const connectors: Segment[] = []
  const route = (from: Rect, to: Rect, straight = false) => {
    const fromSide = sideFor(rectCenter(from), rectCenter(to))
    const toSide = oppositeSide(fromSide)
    const start = sidePoint(from, fromSide)
    const end = sidePoint(to, toSide)
    const points = straight ? [start, end] : orthogonalRoute(start, end, positionForSide(fromSide), positionForSide(toSide))
    points.slice(1).forEach((point, index) => connectors.push({ from: points[index], to: point }))
  }

  const shapes: SceneShape[] = []
  diagram.entities.forEach((entity) => {
    const rect = entityBox(entity.id)
    if (rect) shapes.push({ id: entity.id, rect })
  })
  diagram.relationships.forEach((relationship) => {
    if (isDirectStrongWeakRelationship(diagram, relationship)) {
      const [first, second] = relationship.participants.map((participant) => entityBox(participant.entityId))
      if (first && second) route(first, second)
      return
    }
    const position = relationshipPositions.get(relationship.id)
    if (!position) return
    const rect = boxOf(position, RELATION_SIZE)
    shapes.push({ id: relationship.id, rect, diamond: true })
    relationship.participants.forEach((participant) => {
      const entity = entityBox(participant.entityId)
      if (entity) route(entity, rect)
    })
  })
  ;(diagram.generalizations ?? []).forEach((generalization) => {
    const position = generalizationPositions.get(generalization.id)
    const supertype = entityBox(generalization.supertypeId)
    if (!position || !supertype) return
    const rect = boxOf(position, GENERALIZATION_SIZE)
    shapes.push({ id: generalization.id, rect })
    route(supertype, rect, true)
    generalization.subtypeIds.forEach((subtypeId) => {
      const subtype = entityBox(subtypeId)
      if (subtype) route(rect, subtype)
    })
  })
  return { shapes, connectors }
}

/** Projects semantic data into a disposable React Flow graph. Attribute
 * positions are always derived here; no attribute coordinates are persisted. */
export function renderDiagram(diagram: Diagram, selectedId?: string): RenderedDiagram {
  const nodes: Node<DiagramNodeData>[] = []
  const edges: Edge[] = []
  const view = diagram.view as ViewWithLayout
  const structured = view.layoutMode !== 'freeform'
  const positions = view.positions ?? {}
  const normalizedPosition = (position: Point) => structured ? snapPoint(position) : position
  const entityPositions = new Map<string, Point>()
  const relationshipPositions = new Map<string, Point>()
  const generalizationPositions = new Map<string, Point>()
  const entityWidths = new Map<string, number>()
  const font = view.theme === 'modern' || (view.theme === 'custom' && view.customTheme?.font === 'sans') ? 'sans' : 'serif'
  const cardinalityPlacement = view.cardinalityPlacement ?? 'near-entity'
  const generalizations = diagram.generalizations ?? []

  diagram.entities.forEach((entity, index) => {
    const position = normalizedPosition(positions[entity.id] ?? { x: GRID_SIZE * (5 + index * 10), y: GRID_SIZE * 6 })
    const width = entityWidth(entity.name, font)
    entityPositions.set(entity.id, position)
    entityWidths.set(entity.id, width)
    nodes.push({
      id: nodeId('entity', entity.id), type: 'entity', position,
      width, height: ENTITY_SIZE.height, draggable: true,
      data: {
        semanticId: entity.id, kind: 'entity', label: entity.name, selected: selectedFor(selectedId, entity.id),
        entityKind: entity.kind, kindType: entity.kind, width, height: ENTITY_SIZE.height,
      },
    })
  })

  diagram.relationships.forEach((relationship, index) => {
    const position = normalizedPosition(positions[relationship.id] ?? { x: GRID_SIZE * (10 + index * 12), y: GRID_SIZE * 14 })
    relationshipPositions.set(relationship.id, position)
    if (isDirectStrongWeakRelationship(diagram, relationship)) return
    nodes.push({
      id: nodeId('relationship', relationship.id), type: 'relationship', position,
      width: RELATION_SIZE.width, height: RELATION_SIZE.height, draggable: true,
      data: {
        semanticId: relationship.id, kind: 'relationship', label: relationship.name,
        selected: selectedFor(selectedId, relationship.id), width: RELATION_SIZE.width, height: RELATION_SIZE.height,
        cardinalityPending: Boolean(view.pendingCardinalities?.[relationship.id]),
      },
    })
  })

  generalizations.forEach((generalization, index) => {
    const supertypePosition = entityPositions.get(generalization.supertypeId)
    const supertypeWidth = entityWidths.get(generalization.supertypeId)
    const subtypes = generalization.subtypeIds.flatMap((id) => {
      const position = entityPositions.get(id)
      const width = entityWidths.get(id)
      return position && width ? [{ position, width, height: ENTITY_SIZE.height }] : []
    })
    const position = supertypePosition && supertypeWidth && subtypes.length
      ? generalizationPosition(
        { position: supertypePosition, width: supertypeWidth, height: ENTITY_SIZE.height },
        subtypes,
        structured,
      )
      : normalizedPosition({ x: GRID_SIZE * (8 + index * 8), y: GRID_SIZE * 10 })
    generalizationPositions.set(generalization.id, position)
    const coverageDescription = `${generalization.completeness === 'total' ? 'total' : 'parcial'} y ${generalization.disjointness === 'exclusive' ? 'exclusiva' : 'superpuesta'}`
    nodes.push({
      id: nodeId('generalization', generalization.id),
      type: 'generalization',
      position,
      width: GENERALIZATION_SIZE.width,
      height: GENERALIZATION_SIZE.height,
      draggable: false,
      data: {
        semanticId: generalization.id,
        kind: 'generalization',
        label: generalizationLabel(generalization),
        coverageDescription,
        selected: selectedFor(selectedId, generalization.id),
        width: GENERALIZATION_SIZE.width,
        height: GENERALIZATION_SIZE.height,
      },
    })
  })

  const owners: OwnerGeometry[] = [
    ...diagram.entities.map((entity) => ({
      kind: 'entity' as const,
      id: entity.id,
      position: entityPositions.get(entity.id)!,
      width: entityWidths.get(entity.id)!,
      height: ENTITY_SIZE.height,
      attributes: entity.attributes,
    })),
    ...diagram.relationships.filter((relationship) => !isDirectStrongWeakRelationship(diagram, relationship)).map((relationship) => ({
      kind: 'relationship' as const,
      id: relationship.id,
      position: relationshipPositions.get(relationship.id)!,
      ...RELATION_SIZE,
      attributes: relationship.attributes,
    })),
  ]

  const connectionOccupied = connectionSides(
    diagram,
    entityPositions,
    relationshipPositions,
    generalizationPositions,
    entityWidths,
  )
  const nearbyOwnerOccupied = blockedSidesByNearbyOwners(owners)
  const occupied = (id: string) => {
    const connection = connectionOccupied.get(id)
    const nearby = nearbyOwnerOccupied.get(id)
    if (!connection && !nearby) return undefined
    return {
      north: (connection?.north ?? 0) + (nearby?.north ?? 0),
      east: (connection?.east ?? 0) + (nearby?.east ?? 0),
      south: (connection?.south ?? 0) + (nearby?.south ?? 0),
      west: (connection?.west ?? 0) + (nearby?.west ?? 0),
    }
  }

  const assignments = view.attributeLayout ?? {}
  // Hover and selection re-render the same diagram object; the arrangement
  // depends only on the diagram, so the collision search runs once per edit.
  const arrangements = arrangementCache.get(diagram) ?? resolveAttributeCollisions(
    owners.map((owner) => ({
      owner,
      sides: allocateAttributeSides(owner.attributes, assignments, occupied(owner.id)),
      connectorSides: connectionOccupied.get(owner.id) ?? {},
    })),
    collisionScene(diagram, entityPositions, relationshipPositions, generalizationPositions, entityWidths),
    font,
  )
  arrangementCache.set(diagram, arrangements)
  diagram.entities.forEach((entity) => {
    const { sides, stacking } = arrangements.get(entity.id)!
    const owner: OwnerGeometry = {
      kind: 'entity', id: entity.id, position: entityPositions.get(entity.id)!,
      width: entityWidths.get(entity.id)!, height: ENTITY_SIZE.height, attributes: entity.attributes,
    }
    const projected = ownerAttributeGeometries(owner, sides, stacking)
    const node = nodes.find((candidate) => candidate.id === nodeId('entity', entity.id))
    if (node) node.data.attributeHandles = handlesFor(owner, projected)
    ownerAttributes(owner, selectedId, projected, nodes, edges)
  })
  diagram.relationships.forEach((relationship) => {
    if (isDirectStrongWeakRelationship(diagram, relationship)) return
    const { sides, stacking } = arrangements.get(relationship.id)!
    const owner: OwnerGeometry = {
      kind: 'relationship', id: relationship.id, position: relationshipPositions.get(relationship.id)!,
      ...RELATION_SIZE, attributes: relationship.attributes,
    }
    const projected = ownerAttributeGeometries(owner, sides, stacking)
    const node = nodes.find((candidate) => candidate.id === nodeId('relationship', relationship.id))
    if (node) node.data.attributeHandles = handlesFor(owner, projected)
    ownerAttributes(owner, selectedId, projected, nodes, edges)
  })

  const byId = new Map(diagram.entities.map((entity) => [entity.id, entity]))
  diagram.relationships.forEach((relationship) => {
    if (isDirectStrongWeakRelationship(diagram, relationship)) {
      const [sourceParticipant, targetParticipant] = relationship.participants
      const sourcePosition = entityPositions.get(sourceParticipant.entityId)
      const targetPosition = entityPositions.get(targetParticipant.entityId)
      const sourceWidth = entityWidths.get(sourceParticipant.entityId)
      const targetWidth = entityWidths.get(targetParticipant.entityId)
      if (!sourcePosition || !targetPosition || !sourceWidth || !targetWidth) return
      const sourceSide = sideFor(
        center(sourcePosition, sourceWidth, ENTITY_SIZE.height),
        center(targetPosition, targetWidth, ENTITY_SIZE.height),
      )
      const targetSide = sideFor(
        center(targetPosition, targetWidth, ENTITY_SIZE.height),
        center(sourcePosition, sourceWidth, ENTITY_SIZE.height),
      )
      edges.push({
        id: `direct-relationship-edge:${relationship.id}`,
        type: 'connector',
        source: nodeId('entity', sourceParticipant.entityId),
        target: nodeId('entity', targetParticipant.entityId),
        sourceHandle: staticHandleId('source', sourceSide),
        targetHandle: staticHandleId('target', targetSide),
        selectable: false,
        data: {
          connectorKind: 'participant',
          relationshipId: relationship.id,
          cardinality: displayCardinality(relationship.participants, 0, cardinalityPlacement),
          targetCardinality: displayCardinality(relationship.participants, 1, cardinalityPlacement),
          cardinalityPending: Boolean(view.pendingCardinalities?.[relationship.id]),
          selected: selectedFor(selectedId, relationship.id),
        },
      })
      return
    }
    const participantCounts = new Map<string, number>()
    relationship.participants.forEach((participant) => {
      participantCounts.set(participant.entityId, (participantCounts.get(participant.entityId) ?? 0) + 1)
    })
    const participantOccurrences = new Map<string, number>()
    relationship.participants.forEach((participant, index) => {
      if (!byId.has(participant.entityId)) return
      const entityPosition = entityPositions.get(participant.entityId)!
      const relationshipPosition = relationshipPositions.get(relationship.id)!
      const side = sideFor(
        center(entityPosition, entityWidths.get(participant.entityId)!, ENTITY_SIZE.height),
        center(relationshipPosition, RELATION_SIZE.width, RELATION_SIZE.height),
      )
      const occurrence = participantOccurrences.get(participant.entityId) ?? 0
      participantOccurrences.set(participant.entityId, occurrence + 1)
      const count = participantCounts.get(participant.entityId) ?? 1
      const recursiveOffset = count > 1
        ? (occurrence - (count - 1) / 2) * (count === 2 ? GRID_SIZE * 2 : GRID_SIZE)
        : undefined
      edges.push({
        id: `participant-edge:${relationship.id}:${participant.entityId}:${index}`,
        type: 'connector', source: nodeId('entity', participant.entityId), target: nodeId('relationship', relationship.id),
        sourceHandle: staticHandleId('source', side), targetHandle: staticHandleId('target', oppositeSide(side)),
        data: {
          connectorKind: 'participant',
          relationshipId: relationship.id,
          cardinality: displayCardinality(relationship.participants, index, cardinalityPlacement),
          cardinalityPending: Boolean(view.pendingCardinalities?.[relationship.id]),
          recursiveOffset,
          selected: selectedFor(selectedId, relationship.id),
        },
      })
    })
  })

  generalizations.forEach((generalization) => {
    const position = generalizationPositions.get(generalization.id)
    const supertypePosition = entityPositions.get(generalization.supertypeId)
    const supertypeWidth = entityWidths.get(generalization.supertypeId)
    if (!position || !supertypePosition || !supertypeWidth) return
    const hierarchyCenter = center(position, GENERALIZATION_SIZE.width, GENERALIZATION_SIZE.height)
    const supertypeCenter = center(supertypePosition, supertypeWidth, ENTITY_SIZE.height)
    const sourceSide = sideFor(supertypeCenter, hierarchyCenter)
    const hierarchyTargetSide = oppositeSide(sourceSide)
    edges.push({
      id: `generalization-edge:${generalization.id}:supertype`,
      type: 'connector',
      source: nodeId('entity', generalization.supertypeId),
      target: nodeId('generalization', generalization.id),
      sourceHandle: staticHandleId('source', sourceSide),
      targetHandle: staticHandleId('target', hierarchyTargetSide),
      selectable: false,
      data: {
        connectorKind: 'generalization',
        generalizationId: generalization.id,
        straight: true,
        selected: selectedFor(selectedId, generalization.id),
      },
    })
    generalization.subtypeIds.forEach((subtypeId, index) => {
      const subtypePosition = entityPositions.get(subtypeId)
      const subtypeWidth = entityWidths.get(subtypeId)
      if (!subtypePosition || !subtypeWidth) return
      edges.push({
        id: `generalization-edge:${generalization.id}:subtype:${subtypeId}:${index}`,
        type: 'connector',
        source: nodeId('generalization', generalization.id),
        target: nodeId('entity', subtypeId),
        sourceHandle: staticHandleId('source', sourceSide),
        targetHandle: staticHandleId('target', oppositeSide(sourceSide)),
        selectable: false,
        data: {
          connectorKind: 'generalization',
          generalizationId: generalization.id,
          selected: selectedFor(selectedId, generalization.id),
        },
      })
    })
  })

  return { nodes, edges }
}
