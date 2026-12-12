import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const COLORS = [0xc88372, 0x8aaf9d, 0x89b5cf, 0xc0a3be, 0xc8b284];

export default function Venue3D({ layout, selected, onSelect, admin }) {
  const mountRef = useRef(null); const sceneRef = useRef(null); const selectedRef = useRef(selected);
  const onSelectRef = useRef(onSelect); const [unavailable, setUnavailable] = useState(false);
  selectedRef.current = selected; onSelectRef.current = onSelect;

  useEffect(() => {
    if (!mountRef.current || !layout.seats.length) return;
    if (layout.seats.length > 5000) { setUnavailable(true); return; }
    const container = mountRef.current; let renderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); }
    catch { setUnavailable(true); return; }
    setUnavailable(false); renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth, container.clientHeight); container.appendChild(renderer.domElement);
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0xf4f2ec);
    const camera = new THREE.PerspectiveCamera(45, container.clientWidth / container.clientHeight, 0.1, 2000);
    const tiers = layout.tiers; const tierIndex = new Map(tiers.map((tier, index) => [tier.id, index]));
    const parsed = layout.seats.map(seat => { const parts = seat.label.split('-'); return { seat, row: Number(parts.at(-2)) || 1, col: Number(parts.at(-1)) || 1, tier: tierIndex.get(seat.tierId) || 0 }; });
    const maxCol = Math.max(...parsed.map(p => p.col));
    const tierRows = tiers.map(tier => Math.max(1, ...parsed.filter(p => p.seat.tierId === tier.id).map(p => p.row)));
    const depth = tierRows.reduce((sum, rows) => sum + rows + 1, 0); const width = Math.max(12, maxCol * 1.25 + 5); const size = Math.max(width, depth * 1.3, 18);
    const controls = new OrbitControls(camera, renderer.domElement); controls.enableDamping = true; controls.maxPolarAngle = Math.PI / 2.1; controls.minDistance = size * .4; controls.maxDistance = size * 3; controls.target.set(0, 0, depth / 2 - 3);
    const setView = view => { if (view === 'stage') camera.position.set(0, size * .55, -size * .8); else if (view === 'vip') camera.position.set(size * .55, size * .45, size * .4); else camera.position.set(size * .55, size * 1.05, size * 1.25); controls.update(); };
    setView('aerial'); sceneRef.current = { camera, controls, setView, meshes: [] };
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8b9e92, 2.2));
    const light = new THREE.DirectionalLight(0xffffff, 1.2); light.position.set(10, 30, 10); scene.add(light);
    const floor = new THREE.Mesh(new THREE.BoxGeometry(width + 6, .3, depth + 10), new THREE.MeshStandardMaterial({ color: 0xe3e1d8 })); floor.position.set(0, -.35, depth / 2 - 4); scene.add(floor);
    const stage = new THREE.Mesh(new THREE.BoxGeometry(Math.max(8, width * .65), 1, 3), new THREE.MeshStandardMaterial({ color: 0x35564b })); stage.position.set(0, .2, -4); scene.add(stage);
    const geometry = new THREE.BoxGeometry(.85, .45, .85);
    const offsets = tierRows.map((_, index) => tierRows.slice(0, index).reduce((sum, rows) => sum + rows + 1, 0));
    for (const item of parsed) {
      const material = new THREE.MeshStandardMaterial({ color: item.seat.reserved ? 0xbfc3c1 : COLORS[item.tier % COLORS.length] });
      const mesh = new THREE.Mesh(geometry, material); mesh.position.set((item.col - (maxCol + 1) / 2) * 1.15, .25 + item.tier * .5, offsets[item.tier] + item.row * 1.1); mesh.userData = { seat: item.seat, color: COLORS[item.tier % COLORS.length] }; scene.add(mesh); sceneRef.current.meshes.push(mesh);
    }
    const raycaster = new THREE.Raycaster(); const pointer = new THREE.Vector2(); let down;
    const onDown = e => { down = { x: e.clientX, y: e.clientY }; };
    const onUp = e => { if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5 || admin) return; const rect = renderer.domElement.getBoundingClientRect(); pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1); raycaster.setFromCamera(pointer, camera); const hit = raycaster.intersectObjects(sceneRef.current.meshes)[0]; if (hit && !hit.object.userData.seat.reserved) onSelectRef.current(hit.object.userData.seat.id); };
    renderer.domElement.addEventListener('pointerdown', onDown); renderer.domElement.addEventListener('pointerup', onUp);
    const resize = new ResizeObserver(() => { if (!container.clientWidth || !container.clientHeight) return; camera.aspect = container.clientWidth / container.clientHeight; camera.updateProjectionMatrix(); renderer.setSize(container.clientWidth, container.clientHeight); }); resize.observe(container);
    let frame; const animate = () => { frame = requestAnimationFrame(animate); controls.update(); renderer.render(scene, camera); }; animate();
    return () => { cancelAnimationFrame(frame); resize.disconnect(); renderer.domElement.removeEventListener('pointerdown', onDown); renderer.domElement.removeEventListener('pointerup', onUp); controls.dispose(); scene.traverse(object => { if (object.geometry) object.geometry.dispose(); if (object.material) object.material.dispose(); }); renderer.dispose(); renderer.domElement.remove(); sceneRef.current = null; };
  }, [layout, admin]);

  useEffect(() => { for (const mesh of sceneRef.current?.meshes || []) mesh.material.color.setHex(mesh.userData.seat.reserved ? 0xbfc3c1 : selected.includes(mesh.userData.seat.id) ? 0x5c5bd9 : mesh.userData.color); }, [selected, layout]);
  if (!layout.seats.length) return null;
  return <div className="venue-3d"><div className="venue-3d-toolbar"><strong>Interactive venue</strong><span>Drag to orbit · scroll or pinch to zoom · select a seat</span></div>{unavailable ? <p>3D view is unavailable for this device or large layout. Use the seat list below.</p> : <><div className="venue-canvas" ref={mountRef} role="img" aria-label="3D venue preview. Use the seat list below for keyboard access." /><div className="venue-views"><button type="button" onClick={() => sceneRef.current?.setView('aerial')}>Aerial view</button><button type="button" onClick={() => sceneRef.current?.setView('stage')}>Stage front</button><button type="button" onClick={() => sceneRef.current?.setView('vip')}>Tier view</button></div></>}</div>;
}
