type PackedBytes = Uint8Array & {
	writeUInt32LE(value: number, offset: number): void;
	writeUInt16LE(value: number, offset: number): void;
	writeFloatLE(value: number, offset: number): void;
};

declare const Buffer: {
	alloc(size: number): PackedBytes;
};

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function mixHash(hash, value) {
	hash ^= value | 0;
	return Math.imul(hash, 16777619);
}

function geometryKey(mesh, groups) {
	let hash = 2166136261;
	hash = mixHash(hash, mesh.positions.length);
	hash = mixHash(hash, mesh.indices.length);
	hash = mixHash(hash, groups.length);
	for (let index = 0; index < mesh.indices.length; index++) hash = mixHash(hash, mesh.indices[index]);
	for (let index = 0; index < mesh.positions.length; index++) hash = mixHash(hash, Math.round(mesh.positions[index] * 1000));
	for (const group of groups) {
		hash = mixHash(hash, group.start);
		hash = mixHash(hash, group.count);
	}
	return `${hash >>> 0}:${mesh.positions.length}:${mesh.indices.length}:${groups.length}`;
}

function placementOf(placement) {
	return {
		x: placement?.x || 0,
		y: placement?.y || 0,
		z: placement?.z || 0,
		rx: placement?.rx || 0,
		ry: placement?.ry || 0,
		rz: placement?.rz || 0,
	};
}

export function packMeshes(bodies) {
	const dictionary = [];
	const dictIndex = new Map();
	const intern = (value) => {
		const text = String(value ?? '');
		let index = dictIndex.get(text);
		if (index === undefined) {
			index = dictionary.length;
			dictIndex.set(text, index);
			dictionary.push(text);
		}
		return index;
	};
	const geometries = [];
	const geoIndex = new Map();
	const packed = [];
	for (const body of bodies || []) {
		const mesh = body?.mesh;
		const placement = placementOf(body?.placement);
		const groups = mesh?.groups || [];
		if (!mesh?.positions?.length || !mesh?.indices?.length) {
			packed.push({ id: intern(body?.id), mesh: 65535, placement, faces: [] });
			continue;
		}
		const key = geometryKey(mesh, groups);
		let meshIndex = geoIndex.get(key);
		if (meshIndex === undefined) {
			meshIndex = geometries.length;
			geoIndex.set(key, meshIndex);
			geometries.push({
				positions: Float32Array.from(mesh.positions),
				indices: Uint32Array.from(mesh.indices),
				groups: groups.map((group) => ({ start: group.start | 0, count: group.count | 0 })),
			});
		}
		packed.push({
			id: intern(body.id),
			mesh: meshIndex,
			placement,
			faces: groups.map((group) => intern(group.id || '')),
			parts: mesh.parts || [],
		});
	}
	if (dictionary.length > 65535) throw new Error('Too many mesh names');
	const headerBytes = textEncoder.encode(JSON.stringify({
		meshes: geometries.map((geometry) => ({
			positions: geometry.positions.length,
			indices: geometry.indices.length,
			groups: geometry.groups,
		})),
		parts: packed.map((body) => (body.parts || []).map((part) => ({ id: intern(part.id), start: part.start | 0, count: part.count | 0 }))),
	}));
	const encoded = dictionary.map((text) => textEncoder.encode(text));
	let dictBytes = 4;
	for (const bytes of encoded) dictBytes += 2 + bytes.length;
	let bodyBytes = 4;
	for (const body of packed) bodyBytes += 4 + 24 + 2 + body.faces.length * 2;
	let geomBytes = 0;
	for (const geometry of geometries) geomBytes += geometry.positions.byteLength + geometry.indices.byteLength;
	const pad = (4 - ((4 + headerBytes.length) % 4)) % 4;
	const out = Buffer.alloc(4 + headerBytes.length + pad + geomBytes + dictBytes + bodyBytes);
	out.writeUInt32LE(headerBytes.length, 0);
	out.set(headerBytes, 4);
	let offset = 4 + headerBytes.length + pad;
	for (const geometry of geometries) {
		out.set(new Uint8Array(geometry.positions.buffer, geometry.positions.byteOffset, geometry.positions.byteLength), offset);
		offset += geometry.positions.byteLength;
		out.set(new Uint8Array(geometry.indices.buffer, geometry.indices.byteOffset, geometry.indices.byteLength), offset);
		offset += geometry.indices.byteLength;
	}
	out.writeUInt32LE(dictionary.length, offset);
	offset += 4;
	for (const bytes of encoded) {
		out.writeUInt16LE(bytes.length, offset);
		offset += 2;
		out.set(bytes, offset);
		offset += bytes.length;
	}
	out.writeUInt32LE(packed.length, offset);
	offset += 4;
	for (const body of packed) {
		out.writeUInt16LE(body.id, offset);
		out.writeUInt16LE(body.mesh, offset + 2);
		offset += 4;
		out.writeFloatLE(body.placement.x, offset);
		out.writeFloatLE(body.placement.y, offset + 4);
		out.writeFloatLE(body.placement.z, offset + 8);
		out.writeFloatLE(body.placement.rx, offset + 12);
		out.writeFloatLE(body.placement.ry, offset + 16);
		out.writeFloatLE(body.placement.rz, offset + 20);
		offset += 24;
		out.writeUInt16LE(body.faces.length, offset);
		offset += 2;
		for (const face of body.faces) {
			out.writeUInt16LE(face, offset);
			offset += 2;
		}
	}
	return out;
}

function toBytes(input) {
	if (input instanceof ArrayBuffer) return new Uint8Array(input);
	if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
	throw new Error('Mesh bytes are missing');
}

function floatsAt(bytes, offset, count) {
	const start = bytes.byteOffset + offset;
	if (start % 4 === 0) return new Float32Array(bytes.buffer, start, count);
	const copy = new Float32Array(count);
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	for (let index = 0; index < count; index++) copy[index] = view.getFloat32(offset + index * 4, true);
	return copy;
}

function intsAt(bytes, offset, count) {
	const start = bytes.byteOffset + offset;
	if (start % 4 === 0) return new Uint32Array(bytes.buffer, start, count);
	const copy = new Uint32Array(count);
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	for (let index = 0; index < count; index++) copy[index] = view.getUint32(offset + index * 4, true);
	return copy;
}

export function unpackMeshes(input) {
	const bytes = toBytes(input);
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const headerLength = view.getUint32(0, true);
	const header = JSON.parse(textDecoder.decode(bytes.subarray(4, 4 + headerLength)));
	let offset = 4 + headerLength;
	offset += (4 - (offset % 4)) % 4;
	const meshes = (header.meshes || []).map((mesh) => {
		const positions = floatsAt(bytes, offset, mesh.positions);
		offset += mesh.positions * 4;
		const indices = intsAt(bytes, offset, mesh.indices);
		offset += mesh.indices * 4;
		return { positions, indices, groups: mesh.groups || [] };
	});
	const dictionary = [];
	const dictCount = view.getUint32(offset, true);
	offset += 4;
	for (let index = 0; index < dictCount; index++) {
		const length = view.getUint16(offset, true);
		offset += 2;
		dictionary.push(textDecoder.decode(bytes.subarray(offset, offset + length)));
		offset += length;
	}
	const bodyCount = view.getUint32(offset, true);
	offset += 4;
	const bodies = [];
	for (let index = 0; index < bodyCount; index++) {
		const idIndex = view.getUint16(offset, true);
		const meshIndex = view.getUint16(offset + 2, true);
		offset += 4;
		const placement = {
			x: view.getFloat32(offset, true),
			y: view.getFloat32(offset + 4, true),
			z: view.getFloat32(offset + 8, true),
			rx: view.getFloat32(offset + 12, true),
			ry: view.getFloat32(offset + 16, true),
			rz: view.getFloat32(offset + 20, true),
		};
		offset += 24;
		const faceCount = view.getUint16(offset, true);
		offset += 2;
		const faces = [];
		for (let face = 0; face < faceCount; face++) {
			faces.push(view.getUint16(offset, true));
			offset += 2;
		}
		const geometry = meshIndex === 65535 ? null : meshes[meshIndex];
		const parts = (header.parts?.[index] || []).map((part) => ({
			id: dictionary[part.id] || '',
			start: part.start,
			count: part.count,
		}));
		bodies.push({
			id: dictionary[idIndex] || '',
			placement,
			mesh: geometry
				? {
					positions: geometry.positions,
					indices: geometry.indices,
					groups: geometry.groups.map((group, groupIndex) => ({
						id: dictionary[faces[groupIndex]] || '',
						start: group.start,
						count: group.count,
					})),
					...(parts.length ? { parts } : {}),
				}
				: null,
		});
	}
	return bodies;
}

export function packDocument(document) {
	const bodies = (document?.bodies || []).map((body) => ({ id: body.id, placement: body.placement, mesh: body.mesh }));
	for (const instance of document?.instances || []) {
		for (const body of instance.bodies || []) {
			bodies.push({
				id: `${instance.id}:${body.id}`,
				placement: body.placement,
				mesh: body.mesh,
			});
		}
	}
	if (document?.mesh?.indices?.length) {
		bodies.push({
			id: '__part__',
			placement: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 },
			mesh: document.mesh,
		});
	}
	return packMeshes(bodies);
}

export function shellDocument(document) {
	const blank = { positions: [], indices: [], groups: [] };
	return {
		...document,
		mesh: document?.mesh ? { ...blank } : document?.mesh,
		bodies: (document?.bodies || []).map((body) => ({
			...body,
			mesh: body.mesh ? { ...blank } : body.mesh,
		})),
		instances: (document?.instances || []).map((instance) => ({
			...instance,
			bodies: (instance.bodies || []).map((body) => ({
				...body,
				mesh: body.mesh ? { ...blank } : body.mesh,
			})),
		})),
	};
}
