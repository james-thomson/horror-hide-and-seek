import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import '@babylonjs/loaders/glTF/2.0/Extensions/EXT_texture_webp';
import '@babylonjs/loaders/glTF/2.0/Extensions/KHR_materials_unlit';
import '@babylonjs/loaders/glTF/2.0/glTFLoader';
import '@babylonjs/loaders/glTF/glTFFileLoader';
import '@babylonjs/core/Meshes/instancedMesh';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Material } from '@babylonjs/core/Materials/material';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { boundsOf, FURNITURE, isModel, type ModelId, type Placement } from '../../shared/furniture';
import { floorY } from '../../shared/house';
import { skylightAround } from '../../shared/light';
import { LIGHT_COUNT } from './materials';
import { catchTorchlight } from './torchlight';

/** The toy-like Kenney models are far too cheerful for this house. */
const GLOOM = 0.45;
/** Glossy white lamps look switched on unless they're dulled right down. */
const LAMP_GLOOM = 0.2;

/** Swap the loader's physically based materials for ones a phone draws faster. */
function simplify(source: Material | null, scene: Scene, gloom: number): StandardMaterial {
  const material = new StandardMaterial(`${source?.name ?? 'plain'}-simple`, scene);
  material.maxSimultaneousLights = LIGHT_COUNT;
  material.specularColor = new Color3(0.06, 0.06, 0.06);
  material.specularPower = 24;
  catchTorchlight(material, 'vertices');
  if (source instanceof PBRMaterial) {
    const colour = source.albedoColor.toGammaSpace();
    material.diffuseColor = colour.scale(gloom);
    material.diffuseTexture = source.albedoTexture;
    material.bumpTexture = source.bumpTexture;
    material.invertNormalMapX = source.invertNormalMapX;
    material.invertNormalMapY = source.invertNormalMapY;
    material.backFaceCulling = source.backFaceCulling;
    if (source.needAlphaTesting() && source.albedoTexture) {
      source.albedoTexture.hasAlpha = true;
      material.alphaCutOff = 0.4;
    }
  }
  return material;
}

async function loadModel(id: ModelId, scene: Scene): Promise<Mesh[]> {
  const container = await LoadAssetContainerAsync(`models/${id}.glb`, scene);
  const parts = container.meshes.filter((m): m is Mesh => m instanceof Mesh && m.getTotalVertices() > 0);
  const gloom = id.startsWith('light') ? LAMP_GLOOM : id.startsWith('kenney') ? GLOOM : 1;
  const materials = new Map<Material | null, StandardMaterial>();
  for (const part of parts) {
    // Bake the file's own scaling and mirroring in, so copies are simple.
    part.computeWorldMatrix(true);
    const world = part.getWorldMatrix().clone();
    part.parent = null;
    part.position.setAll(0);
    part.rotationQuaternion = null;
    part.rotation.setAll(0);
    part.scaling.setAll(1);
    part.bakeTransformIntoVertices(world);
    let material = materials.get(part.material);
    if (!material) {
      material = simplify(part.material, scene, gloom);
      materials.set(part.material, material);
    }
    part.material = material;
    part.registerInstancedBuffer('color', 4);
    part.isVisible = false;
    scene.addMesh(part);
  }
  for (const texture of container.textures) scene.addTexture(texture);
  return parts;
}

function placeCopy(part: Mesh, item: Placement, light: number): AbstractMesh {
  const copy = part.createInstance(`${item.room}:${item.id}`);
  copy.position.set(item.x, floorY(item.floor) + item.up, item.z);
  const hangsOnWall = item.id.startsWith('art-');
  // Loading a glTF mirrors it, which leaves some of the models facing away from +z.
  const alreadyFacing = hangsOnWall || item.id.startsWith('kenney');
  const aboutFace = alreadyFacing ? 0 : Math.PI;
  copy.rotation.y = (item.turn * Math.PI) / 2 + aboutFace + (hangsOnWall ? 0 : item.askew);
  if (hangsOnWall) copy.rotation.z = item.askew;
  copy.instancedBuffers['color'] = new Color4(light, light, light, 1);
  copy.isPickable = false;
  copy.freezeWorldMatrix();
  return copy;
}

export async function placeModels(scene: Scene, onProgress: (done: number) => void): Promise<AbstractMesh[]> {
  const wanted = new Map<ModelId, Placement[]>();
  for (const item of FURNITURE) {
    if (isModel(item.id)) wanted.set(item.id, [...(wanted.get(item.id) ?? []), item]);
  }
  let loaded = 0;
  const copies = await Promise.all([...wanted].map(async ([id, items]) => {
    const parts = await loadModel(id, scene);
    onProgress(++loaded / wanted.size);
    return items.flatMap((item) => {
      const light = skylightAround(boundsOf(item));
      return parts.map((part) => placeCopy(part, item, light));
    });
  }));
  return copies.flat();
}
