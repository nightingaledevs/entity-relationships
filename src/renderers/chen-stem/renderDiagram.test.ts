import { Position } from '@xyflow/react'
import { describe, expect, it } from 'vitest'
import { GRID_SIZE } from '../../domain/layout'
import type { AttributeSide, Diagram } from '../../domain/types'
import { createSampleDiagram } from '../../domain/sample'
import { cardinalityLabelPosition, cardinalityLabelSize, offsetConnectionPoint, orthogonalRoute } from './ConnectorEdge'
import { connectionHandleBox, STATIC_HANDLE_SIDES, positionForSide, staticHandleId } from './handles'
import {
  ATTRIBUTE_SIZE,
  COMPOUND_COMPONENT_GAP,
  COMPOUND_COMPONENT_DEPTH,
  COMPOUND_LEAD,
  DIAMOND_INSET,
  ENTITY_SIZE,
  MAX_ENTITY_WIDTH,
  RELATION_SIZE,
  allocateAttributeSides,
  attributeGeometry,
  distributedSlots,
  entityWidth,
  labelTextWidth,
  ownerBoundaryPoint,
  planConnector,
  renderDiagram,
  type OwnerGeometry,
} from './renderDiagram'

const baseDiagram = (overrides: Partial<Diagram> = {}): Diagram => ({
  id: 'test-diagram',
  name: 'Prueba',
  entities: [],
  relationships: [],
  generalizations: [],
  view: { renderer: 'chen-stem', theme: 'academic', positions: {}, layoutMode: 'structured', attributeLayout: {} },
  ...overrides,
})

const entity = (id: string, kind: 'strong' | 'weak' = 'strong') => ({
  id,
  name: id.toUpperCase(),
  kind,
  attributes: [],
})

const attributeNames: Record<string, string[]> = {
  movie: ['id', 'title', 'year', 'duration', 'audio', 'video'],
  episode: ['id', 'title', 'number', 'season', 'year', 'duration', 'audio', 'video'],
  series: ['id', 'name', 'year', 'seasons', 'audio', 'video'],
  category: ['id', 'name', 'description', 'year', 'active'],
  status: ['id', 'name', 'label', 'rank'],
}

const denseFixture = (): Diagram => {
  const entities = Object.entries(attributeNames).map(([id, names]) => ({
    id,
    name: id.toUpperCase(),
    kind: 'strong' as const,
    attributes: names.map((name, index) => ({ id: `${id}-${name}`, name, key: index === 0 })),
  }))
  const relationships: Diagram['relationships'] = [
    {
      id: 'rel-movie-category', name: 'IN',
      participants: [
        { entityId: 'movie', cardinality: { min: 1, max: 1 } },
        { entityId: 'category', cardinality: { min: 1, max: 'n' } },
      ],
      attributes: [{ id: 'rel-movie-category-note', name: 'note', key: false }],
    },
    {
      id: 'rel-series-category', name: 'IN',
      participants: [
        { entityId: 'series', cardinality: { min: 1, max: 1 } },
        { entityId: 'category', cardinality: { min: 1, max: 'n' } },
      ],
      attributes: [{ id: 'rel-series-category-order', name: 'order', key: false }],
    },
    {
      id: 'rel-episode-series', name: 'HAS',
      participants: [
        { entityId: 'episode', cardinality: { min: 1, max: 'n' } },
        { entityId: 'series', cardinality: { min: 1, max: 1 } },
      ],
      attributes: [{ id: 'rel-episode-series-year', name: 'year', key: false }],
    },
    {
      id: 'rel-movie-status', name: 'IN',
      participants: [
        { entityId: 'movie', cardinality: { min: 0, max: 'n' } },
        { entityId: 'status', cardinality: { min: 1, max: 1 } },
      ],
      attributes: [{ id: 'rel-movie-status-since', name: 'since', key: false }],
    },
    {
      id: 'rel-series-status', name: 'IN',
      participants: [
        { entityId: 'series', cardinality: { min: 0, max: 'n' } },
        { entityId: 'status', cardinality: { min: 1, max: 1 } },
      ],
      attributes: [{ id: 'rel-series-status-since', name: 'since', key: false }],
    },
  ]
  const positions = {
    category: { x: 480, y: 48 },
    movie: { x: 72, y: 336 },
    episode: { x: 456, y: 336 },
    series: { x: 840, y: 336 },
    status: { x: 480, y: 624 },
    'rel-movie-category': { x: 192, y: 120 },
    'rel-series-category': { x: 864, y: 120 },
    'rel-episode-series': { x: 720, y: 336 },
    'rel-movie-status': { x: 192, y: 624 },
    'rel-series-status': { x: 864, y: 624 },
  }
  const sideOrder: AttributeSide[] = ['north', 'south', 'east', 'west']
  const attributeLayout = Object.fromEntries([
    ...entities.flatMap((item) => item.attributes.map((attribute, index) => [attribute.id, { side: sideOrder[index % 4] }] as const)),
    ...relationships.flatMap((item, index) => item.attributes.map((attribute) => [attribute.id, { side: sideOrder[index % 4] }] as const)),
  ])
  return baseDiagram({
    entities,
    relationships,
    view: { ...baseDiagram().view, positions, attributeLayout },
  })
}

const localTerminal = (geometry: ReturnType<typeof attributeGeometry>) => ({
  x: geometry.terminal.x - geometry.position.x,
  y: geometry.terminal.y - geometry.position.y,
})

describe('renderDiagram / Chen-stem', () => {
  it('keeps relationship tips on the grid rhythm', () => {
    expect(RELATION_SIZE.width % GRID_SIZE).toBe(0)
    expect(RELATION_SIZE.height % GRID_SIZE).toBe(0)
    expect((RELATION_SIZE.width / 2) % GRID_SIZE).toBe(0)
    expect((RELATION_SIZE.height / 2) % GRID_SIZE).toBe(0)
    expect(DIAMOND_INSET).toBe(0)
  })

  it('projects the sample with deterministic semantic node and edge IDs', () => {
    const diagram = createSampleDiagram()
    const first = renderDiagram(diagram)
    const second = renderDiagram(diagram)

    expect(first.nodes).toHaveLength(8)
    expect(first.edges).toHaveLength(7)
    expect(first.nodes.map(({ id }) => id)).toEqual(second.nodes.map(({ id }) => id))
    expect(first.edges.map(({ id }) => id)).toEqual(second.edges.map(({ id }) => id))
    expect(first.nodes.find((node) => node.id === 'entity:sample-student')?.data).toMatchObject({
      semanticId: 'sample-student', kind: 'entity', label: 'ESTUDIANTE', selected: false,
    })
    expect(first.edges.find((edge) => edge.id === 'participant-edge:sample-enrolls:sample-student:0')?.data)
      .toMatchObject({ cardinality: { min: 0, max: 'n' } })
  })

  it('projects a generalization as a coverage node and cardinality-free branches', () => {
    const diagram = baseDiagram({
      entities: [entity('person'), entity('student'), entity('employee')],
      generalizations: [{
        id: 'person-types',
        supertypeId: 'person',
        subtypeIds: ['student', 'employee'],
        completeness: 'partial',
        disjointness: 'overlapping',
      }],
      view: {
        ...baseDiagram().view,
        positions: {
          person: { x: 240, y: 0 },
          'person-types': { x: 300, y: 192 },
          student: { x: 0, y: 384 },
          employee: { x: 480, y: 384 },
        },
      },
    })
    const rendered = renderDiagram(diagram)
    const hierarchy = rendered.nodes.find((node) => node.id === 'generalization:person-types')
    const branches = rendered.edges.filter((edge) => edge.data?.connectorKind === 'generalization')

    expect(hierarchy?.data).toMatchObject({
      kind: 'generalization',
      label: '(p,s)',
      coverageDescription: 'parcial y superpuesta',
    })
    expect(hierarchy?.position).toEqual({ x: 300, y: 216 })
    expect(hierarchy?.draggable).toBe(false)
    expect(branches).toHaveLength(3)
    expect(branches.every((edge) => edge.data?.cardinality === undefined)).toBe(true)
    expect(branches.map((edge) => edge.target)).toContain('entity:student')
    expect(branches.map((edge) => edge.target)).toContain('entity:employee')
    expect(branches.find((edge) => edge.id.endsWith(':supertype'))).toMatchObject({
      sourceHandle: 'source-south',
      targetHandle: 'target-north',
      data: { straight: true },
    })
    expect(branches.filter((edge) => edge.id.includes(':subtype:'))
      .every((edge) => edge.sourceHandle === 'source-south' && edge.targetHandle === 'target-north')).toBe(true)

    const translated = renderDiagram({
      ...diagram,
      view: {
        ...diagram.view,
        positions: Object.fromEntries(Object.entries(diagram.view.positions).map(([id, point]) => [
          id,
          id === 'person-types' ? point : { x: point.x + 48, y: point.y + 240 },
        ])),
      },
    }).nodes.find((node) => node.id === 'generalization:person-types')
    expect(translated?.position).toEqual({ x: 348, y: 456 })
  })

  it('shows each cardinality at the opposite participant when requested', () => {
    const diagram = baseDiagram({
      entities: [entity('first'), entity('second')],
      relationships: [{
        id: 'relationship', name: 'CONNECTS',
        participants: [
          { entityId: 'first', cardinality: { min: 0, max: 1 } },
          { entityId: 'second', cardinality: { min: 1, max: 'n' } },
        ],
        attributes: [],
      }],
      view: {
        ...baseDiagram().view,
        cardinalityPlacement: 'opposite-entity',
      },
    })
    const edges = renderDiagram(diagram).edges.filter((candidate) => candidate.id.startsWith('participant-edge:'))

    expect(edges.find((edge) => edge.source === 'entity:first')?.data).toMatchObject({ cardinality: { min: 1, max: 'n' } })
    expect(edges.find((edge) => edge.source === 'entity:second')?.data).toMatchObject({ cardinality: { min: 0, max: 1 } })
  })

  describe('connector planning', () => {
    const entityBox = (x: number, y: number) => ({ x, y, width: 192, height: 96 })
    const diamondBox = (x: number, y: number) => ({ x, y, ...RELATION_SIZE })

    it('runs straight, level with the diamond centre, when it lines up with the entity side', () => {
      // Diamond centre y = 72, inside the entity's 0..96 side.
      expect(planConnector(entityBox(0, 0), diamondBox(288, 24), true)).toEqual({
        sourceSide: 'east', targetSide: 'west', sourceShift: 24, targetShift: 0,
      })
      expect(planConnector(entityBox(0, 0), diamondBox(48, 288), true)).toEqual({
        sourceSide: 'south', targetSide: 'north', sourceShift: 0, targetShift: 0,
      })
    })

    it('turns once and enters a diagonal diamond through the tip facing the entity', () => {
      const plan = planConnector(entityBox(0, 0), diamondBox(384, 240), true)
      expect(plan).toMatchObject({ sourceSide: 'east', targetSide: 'north' })
      const start = { x: 192, y: 48 }
      const end = { x: 432, y: 240 }
      const route = orthogonalRoute(start, end, Position.Right, Position.Top)
      expect(route).toEqual([start, { x: 432, y: 48 }, end])
      // The last segment is aligned with the diamond centre (432, 288).
      expect(route.at(-1)!.x).toBe(route.at(-2)!.x)
    })

    it('never ends a straight line on the empty corner of a diamond', () => {
      // Overlapping vertical spans, but the diamond centre (y = 108) is
      // outside the entity side, so a level line would miss the tip.
      const plan = planConnector(entityBox(0, 0), diamondBox(288, 60), true)
      expect(plan.targetShift).toBe(0)
      expect(['north', 'south']).toContain(plan.targetSide)
    })

    it('prefers the elbow that leaves attribute sides free', () => {
      const from = entityBox(0, 0)
      const to = diamondBox(384, 240)
      const northIsBusy = (plan: { targetSide: string }) => plan.targetSide === 'north' ? 2 : 0
      expect(planConnector(from, to, true, northIsBusy)).toMatchObject({ sourceSide: 'south', targetSide: 'west' })
    })

    it('shares any level line between two entities', () => {
      // Spans overlap from y = 60 to 84 (inside 12px margins).
      const plan = planConnector(entityBox(0, 0), entityBox(336, 48))
      expect(plan.sourceSide).toBe('east')
      expect(plan.targetSide).toBe('west')
      expect(48 + plan.sourceShift).toBe(96 + plan.targetShift)
    })

    it('falls back to the middle-to-middle route when shapes nearly touch', () => {
      expect(planConnector(entityBox(0, 0), diamondBox(192, 48), true)).toEqual({
        sourceSide: 'east', targetSide: 'west', sourceShift: 0, targetShift: 0,
      })
    })

    it('renders the planned sides and shifts on participant edges', () => {
      const rendered = renderDiagram(baseDiagram({
        entities: [entity('animal'), entity('species')],
        relationships: [{
          id: 'belongs', name: 'Pertenece a', attributes: [],
          participants: [
            { entityId: 'animal', cardinality: { min: 0, max: 'n' } },
            { entityId: 'species', cardinality: { min: 1, max: 1 } },
          ],
        }],
        view: {
          ...baseDiagram().view,
          positions: { animal: { x: 0, y: 0 }, belongs: { x: 384, y: 240 }, species: { x: 336, y: 528 } },
        },
      }))
      const fromAnimal = rendered.edges.find((edge) => edge.source === 'entity:animal')!
      expect(fromAnimal.sourceHandle).toBe('source-east')
      expect(fromAnimal.targetHandle).toBe('target-north')
      // SPECIES sits straight below the diamond: one vertical segment.
      const fromSpecies = rendered.edges.find((edge) => edge.source === 'entity:species')!
      expect(fromSpecies.sourceHandle).toBe('source-north')
      expect(fromSpecies.targetHandle).toBe('target-south')
      expect(fromSpecies.data?.sourceShift ?? 0).toBe(0)
    })
  })

  it('keeps attribute slots off the points where connectors leave a side', () => {
    expect(distributedSlots(192, 1, [96])).toEqual([72])
    expect(distributedSlots(192, 3, [96])).not.toContain(96)
    expect(distributedSlots(96, 2, [48])).toEqual([24, 72])
    const dense = distributedSlots(96, 6, [48])
    expect(dense).toHaveLength(6)
    expect(dense.every((slot) => Math.abs(slot - 48) >= GRID_SIZE / 2)).toBe(true)
    expect(new Set(dense).size).toBe(6)
    // Without connectors nothing changes.
    expect(distributedSlots(192, 3)).toEqual([24, 96, 168])
  })

  it('never puts an attribute stem on a relationship connector, even when every side is taken', () => {
    // CENTRO has a relationship on each side, so its attribute must share a
    // side with a connector. Its stem must still leave from another point.
    const around = [
      { id: 'north', position: { x: 48, y: -240 }, other: { x: 0, y: -480 } },
      { id: 'east', position: { x: 384, y: 0 }, other: { x: 624, y: 0 } },
      { id: 'south', position: { x: 48, y: 240 }, other: { x: 0, y: 480 } },
      { id: 'west', position: { x: -288, y: 0 }, other: { x: -624, y: 0 } },
    ]
    const diagram = baseDiagram({
      entities: [
        { ...entity('hub'), name: 'CENTRO', attributes: [{ id: 'hub-id', name: 'centro_id', key: true }] },
        ...around.map(({ id }) => entity(`${id}-entity`)),
      ],
      relationships: around.map(({ id }) => ({
        id: `${id}-rel`, name: id, attributes: [],
        participants: [
          { entityId: 'hub', cardinality: { min: 1, max: 1 } },
          { entityId: `${id}-entity`, cardinality: { min: 0, max: 'n' } },
        ],
      })),
      view: {
        ...baseDiagram().view,
        positions: {
          hub: { x: 0, y: 0 },
          ...Object.fromEntries(around.flatMap(({ id, position, other }) => [[`${id}-rel`, position], [`${id}-entity`, other]])),
        },
      },
    })
    const rendered = renderDiagram(diagram)
    const attribute = rendered.nodes.find((node) => node.id.endsWith(':hub-id'))!
    const attachment = attribute.data.attachment as { x: number; y: number }
    const hub = rendered.nodes.find((node) => node.id === 'entity:hub')!
    const middle = attribute.data.side === 'north' || attribute.data.side === 'south'
      ? { axis: attachment.x, at: hub.position.x + hub.width! / 2 }
      : { axis: attachment.y, at: hub.position.y + ENTITY_SIZE.height / 2 }
    expect(Math.abs(middle.axis - middle.at)).toBeGreaterThanOrEqual(GRID_SIZE)
  })

  it('moves the middle of three attributes off a connector on the same side', () => {
    // Like ANIMAL: three north attributes and a relationship straight above.
    const diagram = baseDiagram({
      entities: [
        {
          ...entity('animal'), name: 'ANIMAL', attributes: [
            { id: 'animal-id', name: 'animal_id', key: true },
            { id: 'arrival', name: 'fecha_ingreso', key: false },
            { id: 'origin', name: 'procedencia', key: false },
          ],
        },
        entity('species'),
      ],
      relationships: [{
        id: 'belongs', name: 'Pertenece a', attributes: [],
        participants: [
          { entityId: 'animal', cardinality: { min: 0, max: 'n' } },
          { entityId: 'species', cardinality: { min: 1, max: 1 } },
        ],
      }],
      view: {
        ...baseDiagram().view,
        positions: { animal: { x: 0, y: 0 }, belongs: { x: 48, y: -240 }, species: { x: 0, y: -480 } },
        attributeLayout: { 'animal-id': { side: 'north' }, arrival: { side: 'north' }, origin: { side: 'north' } },
      },
    })
    // Every other side is free, so allocation keeps them off the connector
    // side altogether; force the shared side by blocking the others.
    const blocked = {
      ...diagram,
      relationships: [
        ...diagram.relationships,
        ...['east', 'south', 'west'].map((side) => ({
          id: `${side}-rel`, name: side, attributes: [],
          participants: [
            { entityId: 'animal', cardinality: { min: 1, max: 1 } as const },
            { entityId: `${side}-entity`, cardinality: { min: 0, max: 'n' } as const },
          ],
        })),
      ],
      entities: [...diagram.entities, ...['east', 'south', 'west'].map((side) => entity(`${side}-entity`))],
      view: {
        ...diagram.view,
        positions: {
          ...diagram.view.positions,
          'east-rel': { x: 384, y: 0 }, 'east-entity': { x: 624, y: 0 },
          'south-rel': { x: 48, y: 240 }, 'south-entity': { x: 0, y: 480 },
          'west-rel': { x: -288, y: 0 }, 'west-entity': { x: -624, y: 0 },
        },
      },
    }
    const rendered = renderDiagram(blocked)
    const connectorX = 96
    rendered.nodes.filter((node) => node.id.startsWith('attribute:')).forEach((node) => {
      const attachment = node.data.attachment as { x: number; y: number }
      const onNorth = node.data.side === 'north'
      const onSouth = node.data.side === 'south'
      const onSide = node.data.side === 'east' || node.data.side === 'west'
      if (onNorth || onSouth) expect(attachment.x, String(node.data.label)).not.toBe(connectorX)
      if (onSide) expect(attachment.y, String(node.data.label)).not.toBe(48)
    })
  })

  it('sizes entities in whole pairs of grid cells so connectors leave on the grid', () => {
    const names = ['A', 'PERSONAL_EMPLEADO', 'CATALOGO_ALIMENTO', 'INTERNATIONAL_ENTERPRISE_ACCOUNT_RECORD', 'ZONA_TEMATICA']
    names.forEach((name) => expect(entityWidth(name) % (GRID_SIZE * 2), name).toBe(0))

    // An entity directly above its relationship: the connector is one
    // straight segment, with no half-cell jog between the two centres.
    const result = renderDiagram(baseDiagram({
      entities: [{ ...entity('staff'), name: 'PERSONAL_EMPLEADO' }, entity('care')],
      relationships: [{
        id: 'serves', name: 'Atiende', attributes: [],
        participants: [
          { entityId: 'staff', cardinality: { min: 1, max: 1 } },
          { entityId: 'care', cardinality: { min: 0, max: 'n' } },
        ],
      }],
      view: {
        ...baseDiagram().view,
        positions: { staff: { x: 0, y: 0 }, serves: { x: 72, y: 240 }, care: { x: 480, y: 240 } },
      },
    }))
    const staff = result.nodes.find((node) => node.id === 'entity:staff')!
    const serves = result.nodes.find((node) => node.id === 'relationship:serves')!
    expect(staff.position.x + staff.width! / 2).toBe(serves.position.x + RELATION_SIZE.width / 2)
  })

  it('moves attributes so their labels clear a neighbour that sits close by', () => {
    // Reduced from a real diagram: TANQUE sits one grid cell from the
    // Asignado diamond, and both carry north attributes.
    const diagram = baseDiagram({
      entities: [
        {
          ...entity('tank'), name: 'TANQUE', attributes: [
            { id: 'tank-id', name: 'tanque_id', key: true },
            { id: 'capacity', name: 'capacidad_litros', key: false },
            { id: 'temperature', name: 'temperatura', key: false },
            { id: 'ph', name: 'pH', key: false },
          ],
        },
        { ...entity('animal'), name: 'ANIMAL' },
      ],
      relationships: [{
        id: 'assigned', name: 'Asignado',
        attributes: [
          { id: 'start', name: 'fecha_inicio', key: false },
          { id: 'end', name: 'fecha_fin', key: false },
        ],
        participants: [
          { entityId: 'animal', cardinality: { min: 1, max: 'n' } },
          { entityId: 'tank', cardinality: { min: 1, max: 1 } },
        ],
      }],
      view: {
        ...baseDiagram().view,
        positions: { tank: { x: 0, y: 384 }, assigned: { x: 216, y: 384 }, animal: { x: 336, y: 384 } },
        attributeLayout: {
          'tank-id': { side: 'north' }, capacity: { side: 'north' },
          temperature: { side: 'south' }, ph: { side: 'south' },
          start: { side: 'north' }, end: { side: 'south' },
        },
      },
    })
    const nodes = renderDiagram(diagram).nodes.filter((node) => node.id.startsWith('attribute:'))
    type Box = { left: number; right: number; top: number; bottom: number }
    const labelBox = (node: typeof nodes[number]): Box => {
      const terminal = node.data.terminal as { x: number; y: number }
      const width = Math.min(ATTRIBUTE_SIZE.width - 20, labelTextWidth(node.data.label))
      const side = node.data.side
      const lane = node.data.labelSide
      if (lane === 'east') return { left: terminal.x + 14, right: terminal.x + 14 + width, top: terminal.y - 9, bottom: terminal.y + 9 }
      if (lane === 'west') return { left: terminal.x - 14 - width, right: terminal.x - 14, top: terminal.y - 9, bottom: terminal.y + 9 }
      const cy = side === 'north' ? terminal.y - 21 : terminal.y + 21
      return { left: terminal.x - width / 2, right: terminal.x + width / 2, top: cy - 9, bottom: cy + 9 }
    }
    nodes.forEach((labelled) => {
      const box = labelBox(labelled)
      nodes.forEach((other) => {
        if (other === labelled) return
        const terminal = other.data.terminal as { x: number; y: number }
        const attachment = other.data.attachment as { x: number; y: number }
        const left = Math.min(terminal.x, attachment.x)
        const right = Math.max(terminal.x, attachment.x)
        const top = Math.min(terminal.y, attachment.y)
        const bottom = Math.max(terminal.y, attachment.y)
        const crosses = left < box.right && right > box.left && top < box.bottom && bottom > box.top
        expect(crosses, `${labelled.data.label} crosses the stem of ${other.data.label}`).toBe(false)
        const otherBox = labelBox(other)
        const overlaps = otherBox.left < box.right && otherBox.right > box.left
          && otherBox.top < box.bottom && otherBox.bottom > box.top
        expect(overlaps, `${labelled.data.label} overlaps ${other.data.label}`).toBe(false)
      })
    })
  })

  it('keeps attribute labels off the connectors between entities and relationships', () => {
    // FAMILIA's east label would run straight across the vertical connector
    // between ESPECIE (above) and its relationship (below).
    const diagram = baseDiagram({
      entities: [
        { ...entity('family'), name: 'FAMILIA', attributes: [{ id: 'name', name: 'nombre_taxonomico', key: false }] },
        { ...entity('species'), name: 'ESPECIE' },
        { ...entity('animal'), name: 'ANIMAL' },
      ],
      relationships: [{
        id: 'belongs', name: 'Pertenece a', attributes: [],
        participants: [
          { entityId: 'species', cardinality: { min: 1, max: 1 } },
          { entityId: 'animal', cardinality: { min: 0, max: 'n' } },
        ],
      }],
      view: {
        ...baseDiagram().view,
        positions: { family: { x: 0, y: 0 }, species: { x: 240, y: -240 }, belongs: { x: 288, y: 192 }, animal: { x: 240, y: 432 } },
        attributeLayout: { name: { side: 'east' } },
      },
    })
    const rendered = renderDiagram(diagram)
    const node = rendered.nodes.find((candidate) => candidate.id.endsWith(':name'))!
    const terminal = node.data.terminal as { x: number; y: number }
    const width = Math.min(ATTRIBUTE_SIZE.width - 20, labelTextWidth('nombre_taxonomico'))
    const lane = node.data.labelSide
    const box = lane === 'east'
      ? { left: terminal.x + 14, right: terminal.x + 14 + width, top: terminal.y - 9, bottom: terminal.y + 9 }
      : lane === 'west'
        ? { left: terminal.x - 14 - width, right: terminal.x - 14, top: terminal.y - 9, bottom: terminal.y + 9 }
        : node.data.side === 'north'
          ? { left: terminal.x - width / 2, right: terminal.x + width / 2, top: terminal.y - 30, bottom: terminal.y - 12 }
          : { left: terminal.x - width / 2, right: terminal.x + width / 2, top: terminal.y + 12, bottom: terminal.y + 30 }
    // ESPECIE (centre x = 336) connects straight down to the diamond.
    const connectorX = 336
    const crosses = box.left < connectorX && box.right > connectorX && box.bottom > -144 && box.top < 192
    expect(crosses).toBe(false)
  })

  it('uses stable typography-aware entity widths rounded to the grid', () => {
    expect(entityWidth('USER')).toBe(ENTITY_SIZE.width)
    const long = entityWidth('INTERNATIONAL_ENTERPRISE_ACCOUNT_RECORD')
    expect(long).toBeGreaterThan(ENTITY_SIZE.width)
    expect(long % (GRID_SIZE * 2)).toBe(0)
    expect(entityWidth('M'.repeat(200))).toBe(MAX_ENTITY_WIDTH)

    const result = renderDiagram(baseDiagram({
      entities: [{ ...entity('long'), name: 'INTERNATIONAL_ENTERPRISE_ACCOUNT_RECORD' }],
    }))
    expect(result.nodes[0].width).toBe(long)
    expect(result.nodes[0].data.width).toBe(long)
  })

  it('distributes side slots across the usable rhythm without collapsing dense coordinates', () => {
    expect(distributedSlots(192, 1)).toEqual([96])
    expect(distributedSlots(192, 3)).toEqual([24, 96, 168])
    expect(distributedSlots(96, 3)).toEqual([24, 48, 72])
    const dense = distributedSlots(96, 8)
    expect(new Set(dense).size).toBe(8)
    expect(dense[0]).toBe(6)
    expect(dense.at(-1)).toBe(90)
    expect(dense.every((slot, index) => index === 0 || slot > dense[index - 1])).toBe(true)
  })

  it('puts terminal centers on the exact target-handle coordinates for every side', () => {
    const owner: OwnerGeometry = {
      kind: 'entity', id: 'person', position: { x: 240, y: 240 },
      ...ENTITY_SIZE, attributes: [],
    }
    expect(localTerminal(attributeGeometry(owner, 'east', 0, 1))).toEqual({ x: 6, y: 12 })
    expect(localTerminal(attributeGeometry(owner, 'west', 0, 1))).toEqual({ x: ATTRIBUTE_SIZE.width - 6, y: 12 })
    expect(localTerminal(attributeGeometry(owner, 'north', 0, 1))).toEqual({ x: ATTRIBUTE_SIZE.width / 2, y: 18 })
    expect(localTerminal(attributeGeometry(owner, 'south', 0, 1))).toEqual({ x: ATTRIBUTE_SIZE.width / 2, y: 6 })
  })

  it('gives long compound children enough room to stay visually separate', () => {
    const diagram = baseDiagram({
      entities: [{
        ...entity('person'),
        attributes: [{
          id: 'address', name: 'Dirección', key: false,
          components: [
            { id: 'street', name: 'Calle principal', key: false },
            { id: 'city', name: 'Ciudad de residencia', key: false },
          ],
        }],
      }],
      view: {
        ...baseDiagram().view,
        positions: { person: { x: 0, y: 0 } },
        attributeLayout: { address: { side: 'east' } },
      },
    })
    const result = renderDiagram(diagram)
    const parent = result.nodes.find((node) => node.id === 'attribute:entity:person:address')!
    const children = ['street', 'city'].map((id) => result.nodes.find((node) => node.id.endsWith(`:${id}`))!)

    expect(parent.data.hasComponents).toBe(true)
    expect(children.every((node) => node.data.compoundComponent === true)).toBe(true)
    expect(Math.abs(children[1].position.y - children[0].position.y)).toBe(COMPOUND_COMPONENT_GAP)
    expect((children[0].data.terminal as { x: number }).x - (parent.data.terminal as { x: number }).x)
      .toBe(COMPOUND_COMPONENT_DEPTH)
    expect(COMPOUND_COMPONENT_GAP).toBeGreaterThan(COMPOUND_COMPONENT_DEPTH)
  })

  it('places relationship attribute attachments exactly on the visible diamond', () => {
    const owner: OwnerGeometry = {
      kind: 'relationship', id: 'enrolls', position: { x: 240, y: 240 },
      ...RELATION_SIZE, attributes: [],
    }
    const expected = {
      north: { x: 264, y: 264 },
      east: { x: 312, y: 264 },
      south: { x: 312, y: 312 },
      west: { x: 264, y: 312 },
    }
    Object.entries(expected).forEach(([side, point]) => {
      const attachment = ownerBoundaryPoint(owner, side as AttributeSide, side === 'north' || side === 'east' ? 24 : 72)
      expect(attachment).toEqual(point)
      const localX = attachment.x - owner.position.x
      const localY = attachment.y - owner.position.y
    expect(Math.abs(localX - RELATION_SIZE.width / 2) + Math.abs(localY - RELATION_SIZE.height / 2)).toBe(RELATION_SIZE.width / 2)
    })
  })

  it('uses the same projected attachment for relationship handles and attribute stems', () => {
    const diagram = baseDiagram({
      relationships: [{
        id: 'enrolls', name: 'ENROLLS', participants: [],
        attributes: [
          { id: 'grade', name: 'grade', key: false },
          { id: 'term', name: 'term', key: true },
        ],
      }],
      view: {
        ...baseDiagram().view,
        positions: { enrolls: { x: 240, y: 240 } },
        attributeLayout: { grade: { side: 'north' }, term: { side: 'north' } },
      },
    })
    const result = renderDiagram(diagram)
    const owner = result.nodes.find((node) => node.id === 'relationship:enrolls')!
    const handles = owner.data.attributeHandles as Array<{ id: string; x: number; y: number; offset: number }>
    expect(handles.map(({ offset }) => offset)).toEqual([24, 72])
    handles.forEach((handle) => {
      const attribute = result.nodes.find((node) => node.id.endsWith(`:${handle.id}`))!
      const attachment = attribute.data.attachment as { x: number; y: number }
      const terminal = attribute.data.terminal as { x: number; y: number }
      expect(attachment).toEqual({ x: owner.position.x + handle.x, y: owner.position.y + handle.y })
      expect(terminal.x).toBe(attachment.x)
      expect(terminal.y).toBeLessThan(attachment.y)
      expect(Math.abs(handle.x - RELATION_SIZE.width / 2) + Math.abs(handle.y - RELATION_SIZE.height / 2)).toBe(RELATION_SIZE.width / 2)
    })
  })

  it('supports n-ary participant lists and ignores missing entity references', () => {
    const diagram = baseDiagram({
      entities: [entity('student'), entity('course'), entity('teacher')],
      relationships: [{
        id: 'teaches', name: 'TEACHES',
        participants: [
          { entityId: 'student', cardinality: { min: 0, max: 1 } },
          { entityId: 'course', cardinality: { min: 1, max: 'n' } },
          { entityId: 'teacher', cardinality: { min: 1, max: 1 } },
          { entityId: 'removed', cardinality: { min: 0, max: 'n' } },
        ],
        attributes: [],
      }],
    })
    const participantEdges = renderDiagram(diagram).edges.filter((edge) => edge.id.startsWith('participant-edge:'))
    expect(participantEdges).toHaveLength(3)
    expect(participantEdges.some((edge) => edge.source === 'entity:removed')).toBe(false)
  })

  it('projects participant edges only to the shared static handle contract', () => {
    const edges = renderDiagram(denseFixture()).edges.filter((edge) => edge.id.startsWith('participant-edge:'))
    const sourceIds = new Set(STATIC_HANDLE_SIDES.map((side) => staticHandleId('source', side)))
    const targetIds = new Set(STATIC_HANDLE_SIDES.map((side) => staticHandleId('target', side)))
    expect(edges.every((edge) => sourceIds.has(edge.sourceHandle!))).toBe(true)
    expect(edges.every((edge) => targetIds.has(edge.targetHandle!))).toBe(true)
    expect(positionForSide('north')).toBe(Position.Top)
    expect(positionForSide('east')).toBe(Position.Right)
    expect(positionForSide('south')).toBe(Position.Bottom)
    expect(positionForSide('west')).toBe(Position.Left)
  })

  it('keeps oversized target handles anchored to the visible boundary', () => {
    expect(connectionHandleBox('north', RELATION_SIZE.width, RELATION_SIZE.height, 44, 0)).toEqual({ left: 26, top: 0, width: 44, height: 44 })
    expect(connectionHandleBox('east', RELATION_SIZE.width, RELATION_SIZE.height, 44, 0)).toEqual({ left: 52, top: 26, width: 44, height: 44 })
    expect(connectionHandleBox('south', RELATION_SIZE.width, RELATION_SIZE.height, 44, 0)).toEqual({ left: 26, top: 52, width: 44, height: 44 })
    expect(connectionHandleBox('west', RELATION_SIZE.width, RELATION_SIZE.height, 44, 0)).toEqual({ left: 0, top: 26, width: 44, height: 44 })
  })

  it('marks gesture-created cardinalities as incomplete in the projection', () => {
    const diagram = baseDiagram({
      entities: [entity('source'), entity('target')],
      relationships: [{
        id: 'connects', name: 'CONNECTS',
        participants: [
          { entityId: 'source', cardinality: { min: 0, max: 'n' } },
          { entityId: 'target', cardinality: { min: 0, max: 'n' } },
        ],
        attributes: [],
      }],
      view: {
        ...baseDiagram().view,
        positions: {
          source: { x: 0, y: 0 }, target: { x: 384, y: 0 }, connects: { x: 192, y: 0 },
        },
        pendingCardinalities: { connects: true },
      },
    })
    const result = renderDiagram(diagram)
    expect(result.nodes.find((node) => node.id === 'relationship:connects')?.data.cardinalityPending).toBe(true)
    expect(result.edges.filter((edge) => edge.id.startsWith('participant-edge:'))
      .every((edge) => edge.data?.cardinalityPending === true)).toBe(true)
  })

  it('projects recursive participants as two distinct grid-aligned connector lanes', () => {
    const diagram = baseDiagram({
      entities: [entity('professor')],
      relationships: [{
        id: 'teaches', name: 'IMPARTE',
        participants: [
          { entityId: 'professor', cardinality: { min: 1, max: 1 } },
          { entityId: 'professor', cardinality: { min: 0, max: 'n' } },
        ],
        attributes: [],
      }],
      view: {
        ...baseDiagram().view,
        positions: { professor: { x: 0, y: 0 }, teaches: { x: 240, y: 0 } },
      },
    })
    const edges = renderDiagram(diagram).edges.filter((edge) => edge.id.startsWith('participant-edge:'))
    expect(edges).toHaveLength(2)
    expect(edges.map((edge) => edge.data?.recursiveOffset)).toEqual([-24, 24])
    expect(new Set(edges.map((edge) => edge.sourceHandle))).toEqual(new Set(['source-east']))
    expect(new Set(edges.map((edge) => edge.targetHandle))).toEqual(new Set(['target-west']))

    const source = edges.map((edge) => offsetConnectionPoint({ x: 192, y: 48 }, Position.Right, edge.data?.recursiveOffset as number, 'source'))
    const target = edges.map((edge) => offsetConnectionPoint({ x: 240, y: 48 }, Position.Left, edge.data?.recursiveOffset as number, 'target'))
    expect(source).toEqual([{ x: 192, y: 24 }, { x: 192, y: 72 }])
    expect(target).toEqual([{ x: 264, y: 24 }, { x: 264, y: 72 }])
    expect(orthogonalRoute(source[0], target[0], Position.Right, Position.Left)).toEqual([
      { x: 192, y: 24 }, { x: 264, y: 24 },
    ])
  })

  it('keeps the dense five-entity fixture aligned, attached, and non-draggable', () => {
    const diagram = denseFixture()
    const result = renderDiagram(diagram)
    const attributes = result.nodes.filter((node) => node.data.kind === 'attribute')
    const majors = result.nodes.filter((node) => node.data.kind !== 'attribute')
    const relationIds = diagram.relationships.map(({ id }) => id)

    expect(new Set(relationIds).size).toBe(relationIds.length)
    expect(diagram.relationships.filter((relationship) => relationship.participants.some(({ entityId }) => entityId === 'category'))).toHaveLength(2)
    expect(attributes).toHaveLength(34)
    expect(attributes.every((node) => node.draggable === false && node.selectable === false)).toBe(true)
    expect(majors.every((node) => node.position.x % 24 === 0 && node.position.y % 24 === 0)).toBe(true)
    expect(result.edges.filter((edge) => edge.id.startsWith('participant-edge:'))).toHaveLength(10)
    expect(new Set(result.edges.filter((edge) => edge.id.startsWith('participant-edge:')).map((edge) => edge.sourceHandle)))
      .toEqual(new Set(['source-north', 'source-east', 'source-south', 'source-west']))

    majors.forEach((owner) => {
      const handles = owner.data.attributeHandles as Array<{ id: string; side: AttributeSide; x: number; y: number; offset: number }>
      expect(new Set(handles.map(({ id }) => id)).size).toBe(handles.length)
      const bySide = handles.reduce<Partial<Record<AttributeSide, typeof handles>>>((groups, handle) => {
        const group = groups[handle.side] ?? []
        group.push(handle)
        groups[handle.side] = group
        return groups
      }, {})
      Object.values(bySide).forEach((sideHandles) => {
        if (sideHandles) expect(new Set(sideHandles.map(({ offset }) => offset)).size).toBe(sideHandles.length)
      })
      if (owner.data.kind === 'relationship') {
        handles.forEach(({ x, y }) => expect(Math.abs(x - RELATION_SIZE.width / 2) + Math.abs(y - RELATION_SIZE.height / 2)).toBe(RELATION_SIZE.width / 2))
      }
    })

    const movedDiagram = denseFixture()
    movedDiagram.view.positions.movie = { x: 120, y: 384 }
    const moved = renderDiagram(movedDiagram)
    attributes.filter((node) => node.data.ownerId === 'movie').forEach((node) => {
      const next = moved.nodes.find((candidate) => candidate.id === node.id)!
      expect(next.position).toEqual({ x: node.position.x + 48, y: node.position.y + 48 })
    })
  })

  it('reflows the stepped side cleanly after an attribute is deleted', () => {
    const make = (ids: string[]) => baseDiagram({
      entities: [{ ...entity('person'), attributes: ids.map((id) => ({ id, name: id, key: false })) }],
      view: {
        ...baseDiagram().view,
        attributeLayout: Object.fromEntries(ids.map((id) => [id, { side: 'north' as const }])),
      },
    })
    const before = renderDiagram(make(['one', 'two', 'three']))
    const after = renderDiagram(make(['one', 'three']))
    const step = (rendered: ReturnType<typeof renderDiagram>, id: string) =>
      rendered.nodes.find((node) => node.id.endsWith(`:${id}`))!.data.step
    // Pyramid: the middle attribute rises above the outer ones.
    expect(['one', 'two', 'three'].map((id) => step(before, id))).toEqual([0, 1, 0])
    expect(['one', 'three'].map((id) => step(after, id))).toEqual([0, 0])
    const afterThree = after.nodes.find((node) => node.id.endsWith(':three'))!
    expect(afterThree.data.side).toBe('north')
    expect(afterThree.data.labelSide).toBe('east')
  })

  it.each(['north', 'south'] as const)('keeps long %s labels off every other attribute stem', (side) => {
    const names = [
      'fecha_de_nacimiento_completa', 'correo_electronico_principal', 'telefono',
      'direccion_de_residencia_actual', 'codigo_postal_del_domicilio', 'nombre',
    ]
    const attributes = names.map((name, index) => ({ id: `a${index}`, name, key: false, multivalued: index === 2 }))
    const diagram = baseDiagram({
      entities: [{ ...entity('person'), attributes }],
      view: {
        ...baseDiagram().view,
        positions: { person: { x: 480, y: 480 } },
        attributeLayout: Object.fromEntries(attributes.map(({ id }) => [id, { side }])),
      },
    })
    const nodes = renderDiagram(diagram).nodes.filter((node) => node.id.startsWith('attribute:'))
    expect(nodes).toHaveLength(names.length)
    type Box = { left: number; right: number; top: number; bottom: number }
    // Worst case: every label is as wide as its lane allows.
    const labelBox = (node: typeof nodes[number]): Box => {
      const { x, y } = node.position
      const lane = node.data.labelSide
      if (lane === 'west' || lane === 'east') {
        const multivalued = Boolean(node.data.multivalued)
        const top = multivalued ? y + (side === 'north' ? -21 : 27) : y + 3
        const inset = multivalued ? 32 : 20
        return lane === 'west'
          ? { left: x, right: x + ATTRIBUTE_SIZE.width - inset, top, bottom: top + 18 }
          : { left: x + inset, right: x + ATTRIBUTE_SIZE.width, top, bottom: top + 18 }
      }
      return side === 'north'
        ? { left: x, right: x + ATTRIBUTE_SIZE.width, top: y - 12, bottom: y + 6 }
        : { left: x, right: x + ATTRIBUTE_SIZE.width, top: y + 18, bottom: y + 36 }
    }
    nodes.forEach((labelled) => {
      const box = labelBox(labelled)
      nodes.forEach((other) => {
        if (other === labelled) return
        const terminal = other.data.terminal as { x: number; y: number }
        const attachment = other.data.attachment as { x: number; y: number }
        const stemTop = Math.min(terminal.y, attachment.y)
        const stemBottom = Math.max(terminal.y, attachment.y)
        const crosses = terminal.x > box.left && terminal.x < box.right
          && stemTop < box.bottom && stemBottom > box.top
        expect(crosses, `${labelled.data.label} crosses the stem of ${other.data.label}`).toBe(false)
      })
    })
  })

  it('moves attributes away from a side newly occupied by a relationship', () => {
    const person = {
      ...entity('person'),
      attributes: [{ id: 'person-id', name: 'id', key: true }],
    }
    const other = entity('other')
    const relationship: Diagram['relationships'][number] = {
      id: 'rel', name: 'RELATES',
      participants: [
        { entityId: 'person', cardinality: { min: 1, max: 1 } },
        { entityId: 'other', cardinality: { min: 1, max: 1 } },
      ],
      attributes: [],
    }
    const beforeMove = baseDiagram({
      entities: [person, other],
      relationships: [relationship],
      view: {
        ...baseDiagram().view,
        positions: { person: { x: 0, y: 0 }, other: { x: 600, y: 0 }, rel: { x: 240, y: 0 } },
        attributeLayout: { 'person-id': { side: 'north' } },
      },
    })
    const afterMove = {
      ...beforeMove,
      view: {
        ...beforeMove.view,
        positions: { ...beforeMove.view.positions, rel: { x: 0, y: -240 } },
      },
    }

    expect(renderDiagram(beforeMove).nodes.find((node) => node.id.endsWith(':person-id'))?.data.side)
      .toBe('north')
    expect(renderDiagram(afterMove).nodes.find((node) => node.id.endsWith(':person-id'))?.data.side)
      .not.toBe('north')
    expect(renderDiagram(afterMove).edges.find((edge) => edge.id === 'participant-edge:rel:person:0')?.sourceHandle)
      .toBe('source-north')
  })

  it('moves an attribute away from a side blocked by a nearby entity', () => {
    const person = {
      ...entity('person'),
      attributes: [{ id: 'person-id', name: 'id', key: true }],
    }
    const other = entity('other')
    const crowded = baseDiagram({
      entities: [person, other],
      view: {
        ...baseDiagram().view,
        positions: { person: { x: 0, y: 0 }, other: { x: 240, y: 0 } },
        attributeLayout: { 'person-id': { side: 'east' } },
      },
    })
    const clear = {
      ...crowded,
      view: { ...crowded.view, positions: { ...crowded.view.positions, other: { x: 480, y: 0 } } },
    }

    expect(renderDiagram(clear).nodes.find((node) => node.id.endsWith(':person-id'))?.data.side).toBe('east')
    expect(renderDiagram(crowded).nodes.find((node) => node.id.endsWith(':person-id'))?.data.side).not.toBe('east')
  })

  it('treats occupied sides as hard blockers while a free side exists', () => {
    const attributes = [{ id: 'id', name: 'id', key: true }]
    expect(allocateAttributeSides(attributes, { id: { side: 'east' } }, { east: 1 }).id)
      .not.toBe('east')
  })

  it('routes every connector orthogonally', () => {
    const routes = [
      orthogonalRoute({ x: 0, y: 0 }, { x: 100, y: 0 }, Position.Right, Position.Left),
      orthogonalRoute({ x: 0, y: 0 }, { x: 100, y: 80 }, Position.Right, Position.Left),
      orthogonalRoute({ x: 0, y: 0 }, { x: 100, y: 80 }, Position.Bottom, Position.Left),
    ]
    routes.forEach((points) => points.slice(1).forEach((point, index) => {
      const previous = points[index]
      expect(point.x === previous.x || point.y === previous.y).toBe(true)
    }))
    expect(routes[0]).toEqual([{ x: 0, y: 0 }, { x: 100, y: 0 }])
  })

  describe('cardinality label placement', () => {
    type Box = { left: number; right: number; top: number; bottom: number }
    const labelBox = (center: { x: number; y: number }, text = '(0,n)'): Box => {
      const { width, height } = cardinalityLabelSize(text)
      return {
        left: center.x - width / 2, right: center.x + width / 2,
        top: center.y - height / 2, bottom: center.y + height / 2,
      }
    }
    const overlaps = (a: Box, b: Box) =>
      a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
    const crossesSegment = (box: Box, start: { x: number; y: number }, end: { x: number; y: number }) => {
      const segment: Box = {
        left: Math.min(start.x, end.x), right: Math.max(start.x, end.x),
        top: Math.min(start.y, end.y), bottom: Math.max(start.y, end.y),
      }
      return box.left <= segment.right && segment.left <= box.right
        && box.top <= segment.bottom && segment.top <= box.bottom
    }

    it('places a horizontal label beside the source node, off the connector', () => {
      // Entity occupies x <= 0; diamond starts at x = 200.
      const route = [{ x: 0, y: 50 }, { x: 200, y: 50 }]
      const box = labelBox(cardinalityLabelPosition(route, 'start'))
      expect(box.left).toBeGreaterThan(0)
      expect(box.bottom).toBeLessThan(50)
      expect(box.right).toBeLessThan(100)
    })

    it('keeps vertical labels clear of the line and the node above', () => {
      const route = [{ x: 100, y: 0 }, { x: 100, y: 160 }]
      const box = labelBox(cardinalityLabelPosition(route, 'start'))
      expect(box.left).toBeGreaterThan(100)
      expect(box.top).toBeGreaterThan(0)
    })

    it('places the label away from the first elbow', () => {
      const route = orthogonalRoute({ x: 0, y: 0 }, { x: 100, y: 80 }, Position.Right, Position.Top)
      const box = labelBox(cardinalityLabelPosition(route, 'start'))
      route.slice(1).forEach((point, index) => {
        expect(crossesSegment(box, route[index], point)).toBe(false)
      })
      const upward = orthogonalRoute({ x: 0, y: 80 }, { x: 100, y: 0 }, Position.Right, Position.Bottom)
      const upwardBox = labelBox(cardinalityLabelPosition(upward, 'start'))
      upward.slice(1).forEach((point, index) => {
        expect(crossesSegment(upwardBox, upward[index], point)).toBe(false)
      })
    })

    it('keeps both labels of a direct connector apart and next to their own entity', () => {
      const route = [{ x: 0, y: 0 }, { x: 240, y: 0 }]
      const source = labelBox(cardinalityLabelPosition(route, 'start'))
      const target = labelBox(cardinalityLabelPosition(route, 'end'))
      expect(overlaps(source, target)).toBe(false)
      expect(source.left).toBeGreaterThan(0)
      expect(target.right).toBeLessThan(240)
    })

    it('separates the labels of a recursive pair', () => {
      const upper = [{ x: 0, y: -24 }, { x: 200, y: -24 }]
      const lower = [{ x: 0, y: 24 }, { x: 200, y: 24 }]
      const upperBox = labelBox(cardinalityLabelPosition(upper, 'start', '(0,n)', -1))
      const lowerBox = labelBox(cardinalityLabelPosition(lower, 'start', '(0,n)', 1))
      expect(overlaps(upperBox, lowerBox)).toBe(false)
      expect(crossesSegment(upperBox, lower[0], lower[1])).toBe(false)
      expect(crossesSegment(lowerBox, upper[0], upper[1])).toBe(false)
    })
  })

  it('projects compound attribute components as branches from their parent', () => {
    const diagram = baseDiagram({
      entities: [{
        ...entity('person'),
        attributes: [{
          id: 'name', name: 'Nombre', key: false,
          components: [
            { id: 'first-name', name: 'Nombre', key: false },
            { id: 'first-surname', name: 'Primer apellido', key: false },
            { id: 'second-surname', name: 'Segundo apellido', key: false },
          ],
        }],
      }],
      view: {
        ...baseDiagram().view,
        positions: { person: { x: 0, y: 0 } },
        attributeLayout: { name: { side: 'east' } },
      },
    })
    const rendered = renderDiagram(diagram)
    const parent = rendered.nodes.find((node) => node.id.endsWith(':name'))
    const componentEdges = rendered.edges.filter((edge) => edge.id.startsWith('component-edge:'))

    expect(parent?.data.hasComponents).toBe(true)
    expect((parent?.data.terminal as { x: number }).x - (parent?.data.attachment as { x: number }).x).toBe(COMPOUND_LEAD)
    expect(componentEdges).toHaveLength(3)
    expect(new Set(componentEdges.map((edge) => edge.source))).toEqual(new Set([parent?.id]))
  })

  it('marks multivalued attributes for the three-way fork renderer', () => {
    const diagram = baseDiagram({
      entities: [{
        ...entity('client'),
        attributes: [{ id: 'phones', name: 'Teléfonos', key: false, multivalued: true }],
      }],
      view: {
        ...baseDiagram().view,
        positions: { client: { x: 0, y: 0 } },
        attributeLayout: { phones: { side: 'east' } },
      },
    })

    expect(renderDiagram(diagram).nodes.find((node) => node.id.endsWith(':phones'))?.data.multivalued)
      .toBe(true)
  })

  it('renders a strong-to-weak relationship as one direct line without a diamond', () => {
    const diagram = baseDiagram({
      entities: [entity('owner'), entity('dependent', 'weak')],
      relationships: [{
        id: 'identifies', name: 'IDENTIFICA', attributes: [],
        participants: [
          { entityId: 'owner', cardinality: { min: 1, max: 1 } },
          { entityId: 'dependent', cardinality: { min: 1, max: 'n' } },
        ],
      }],
      view: {
        ...baseDiagram().view,
        positions: { owner: { x: 0, y: 0 }, dependent: { x: 480, y: 0 }, identifies: { x: 240, y: 0 } },
      },
    })
    const rendered = renderDiagram(diagram)
    const direct = rendered.edges.find((edge) => edge.id === 'direct-relationship-edge:identifies')

    expect(rendered.nodes.some((node) => node.id === 'relationship:identifies')).toBe(false)
    expect(direct?.source).toBe('entity:owner')
    expect(direct?.target).toBe('entity:dependent')
    expect(direct?.data?.targetCardinality).toEqual({ min: 1, max: 'n' })
  })
})
