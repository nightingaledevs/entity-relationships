import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import type { DiagramNodeData } from '../types'

type AttributeNodeData = DiagramNodeData & {
  key?: boolean
  hasComponents?: boolean
  compoundComponent?: boolean
  multivalued?: boolean
  lane?: 'north' | 'east' | 'south' | 'west'
  side?: 'north' | 'east' | 'south' | 'west'
  /** Visual lane of the label and terminal; defaults to the stem side. */
  labelSide?: 'north' | 'east' | 'south' | 'west'
}

/** The terminal handle is laid over the visual marker so stems have no gap. */
type AttributeNodeType = Node<AttributeNodeData, 'attribute'>

export function AttributeNode({ data, selected }: NodeProps<AttributeNodeType>) {
  const side = data.side ?? data.lane ?? 'east'
  const lane = data.labelSide ?? side
  // A north/south label that runs sideways keeps its vertical stem.
  const sideways = lane !== side
  const terminalHandleStyle: React.CSSProperties = lane === 'east'
    ? { left: 0, top: 6, transform: 'none' }
    : lane === 'west'
      ? { left: 'auto', right: 0, top: 6, transform: 'none' }
      : lane === 'north'
        ? { left: 90, top: 'auto', bottom: 0, transform: 'none' }
        : { left: 90, top: 0, bottom: 'auto', transform: 'none' }
  return (
    <div
      className={`chen-node chen-attribute-node chen-attribute-node--${lane}${sideways ? ` is-sideways is-stem-${side}` : ''}${data.hasComponents ? ' is-compound' : ''}${data.compoundComponent ? ' is-compound-component' : ''}${data.multivalued ? ' is-multivalued' : ''}${selected || data.selected ? ' is-selected' : ''}`}
      aria-label={`Atributo ${data.label}`}
      style={{ width: 192, height: 24 }}
    >
      <span className={`chen-attribute-node__terminal${data.key ? ' is-key' : ''}`} aria-hidden="true" />
      {data.multivalued && !data.hasComponents && <svg className="chen-multivalue-fork" viewBox="0 0 48 48" aria-hidden="true">
        <path d="M 6 24 L 20 24 M 20 24 L 44 9 M 20 24 L 44 24 M 20 24 L 44 39" />
      </svg>}
      <span className={`chen-node__label${data.key ? ' is-key' : ''}`}>{data.label || 'Sin nombre'}</span>
      <Handle
        className={`chen-hidden-handle chen-terminal-handle chen-terminal-handle--${lane}`}
        type="target"
        position={side === 'north' ? Position.Bottom : side === 'east' ? Position.Left : side === 'south' ? Position.Top : Position.Right}
        id="target-terminal"
        style={terminalHandleStyle}
      />
      {data.hasComponents && <Handle
        className={`chen-hidden-handle chen-terminal-handle chen-terminal-handle--${lane}`}
        type="source"
        position={side === 'north' ? Position.Bottom : side === 'east' ? Position.Left : side === 'south' ? Position.Top : Position.Right}
        id="source-components"
        style={terminalHandleStyle}
      />}
    </div>
  )
}
