import type { Node, StorageBufferAttribute } from 'three/webgpu';
import { float, int, storage, uint, vec3 } from 'three/tsl';

/** Render vertices per side that are enough to hide the simulation mesh. */
const TARGET_POINTS_PER_SIDE = 320;

/** Render vertices per side for the baked, frozen cloth: dense enough that no facets show. */
export const BAKED_POINTS_PER_SIDE = 960;

/** Into how many parts a quad of the simulation mesh is split for drawing. */
export function subdivisions(resolution: number, baked = false): number {
  const target = baked ? BAKED_POINTS_PER_SIDE : TARGET_POINTS_PER_SIDE;
  return Math.max(1, Math.round(target / (resolution - 1)));
}

/** Cubic B-spline weights of four neighboring nodes, and their derivatives. */
function weights(t: Node<'float'>) {
  const t2 = t.mul(t);
  const t3 = t2.mul(t);
  return {
    value: [
      t3.negate().add(t2.mul(3)).sub(t.mul(3)).add(1).div(6),
      t3.mul(3).sub(t2.mul(6)).add(4).div(6),
      t3.mul(-3).add(t2.mul(3)).add(t.mul(3)).add(1).div(6),
      t3.div(6),
    ],
    slope: [
      t2.negate().add(t.mul(2)).sub(1).mul(0.5),
      t2.mul(3).sub(t.mul(4)).mul(0.5),
      t2.mul(-3).add(t.mul(2)).add(1).mul(0.5),
      t2.mul(0.5),
    ],
  };
}

/**
 * A curved surface along the simulation nodes, evaluated per render vertex. It does not
 * pass exactly through them, which evens out jagged folds. Hems and corners stay exact.
 * `vertex` is the index in the render mesh, which has `(resolution - 1) * subdivisions + 1`
 * vertices per side.
 */
export function smoothSurface(
  positionAttribute: StorageBufferAttribute,
  resolution: number,
  subdivisions: number,
  vertex: Node<'uint'>,
) {
  const nodes = storage(positionAttribute, 'vec4', resolution * resolution).toReadOnly();
  const renderResolution = uint((resolution - 1) * subdivisions + 1);
  // Position on the simulation grid, in quads.
  const column = float(vertex.mod(renderResolution)).div(subdivisions);
  const row = float(vertex.div(renderResolution)).div(subdivisions);
  const quadColumn = column.floor().min(resolution - 2);
  const quadRow = row.floor().min(resolution - 2);
  const columnWeights = weights(column.sub(quadColumn));
  const rowWeights = weights(row.sub(quadRow));

  const node = (nodeRow: Node<'int'>, nodeColumn: Node<'int'>) => nodes.element(nodeRow.mul(resolution).add(nodeColumn)).xyz;
  // Beyond the hem the cloth is continued in a straight line, by mirroring through
  // the outermost node. Inside, both reads hit the same node.
  const extendedNode = (nodeRow: Node<'int'>, nodeColumn: Node<'int'>) => {
    const edgeRow = int(float(nodeRow).clamp(0, resolution - 1));
    const edgeColumn = int(float(nodeColumn).clamp(0, resolution - 1));
    const mirrored = node(edgeRow.mul(2).sub(nodeRow), edgeColumn.mul(2).sub(nodeColumn));
    return node(edgeRow, edgeColumn).mul(2).sub(mirrored);
  };

  let sum: Node<'vec3'> = vec3(0);
  let dColumn: Node<'vec3'> = vec3(0);
  let dRow: Node<'vec3'> = vec3(0);
  for (let rowOffset = 0; rowOffset < 4; rowOffset++) {
    for (let columnOffset = 0; columnOffset < 4; columnOffset++) {
      const nodePosition = extendedNode(int(quadRow).add(rowOffset - 1), int(quadColumn).add(columnOffset - 1)).toVar();
      sum = sum.add(nodePosition.mul(columnWeights.value[columnOffset]!.mul(rowWeights.value[rowOffset]!)));
      dColumn = dColumn.add(nodePosition.mul(columnWeights.slope[columnOffset]!.mul(rowWeights.value[rowOffset]!)));
      dRow = dRow.add(nodePosition.mul(columnWeights.value[columnOffset]!.mul(rowWeights.slope[rowOffset]!)));
    }
  }
  // Rows run towards +z and columns towards +x, so this points up on the flat cloth.
  return { position: sum, normal: dRow.cross(dColumn).normalize() };
}
