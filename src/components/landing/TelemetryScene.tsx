"use client";

import { useMemo, useRef } from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree } from "@react-three/fiber";

/**
 * 3D telemetry core: a central node lattice with precision orbital rings and
 * cyan data pulses. Pointer parallax + scroll tilt; colors per the GET pAId
 * palette (void black, royal blue, silver, white speculars, cyan pulses).
 */
function CoreNode() {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    ref.current.rotation.y = clock.elapsedTime * 0.12;
    ref.current.rotation.x = Math.sin(clock.elapsedTime * 0.2) * 0.08;
  });
  return (
    <mesh ref={ref}>
      <icosahedronGeometry args={[1.15, 1]} />
      <meshStandardMaterial color="#2563eb" emissive="#1d4ed8" emissiveIntensity={0.6} roughness={0.25} metalness={0.7} flatShading wireframe={false} />
    </mesh>
  );
}

function Ring({ radius, tilt, speed, color, opacity }: { radius: number; tilt: [number, number, number]; speed: number; color: string; opacity: number }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.rotation.z = clock.elapsedTime * speed;
  });
  return (
    <group rotation={tilt}>
      <mesh ref={ref}>
        <torusGeometry args={[radius, 0.012, 12, 160]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.55} transparent opacity={opacity} />
      </mesh>
    </group>
  );
}

function Pulses({ count = 24 }: { count?: number }) {
  const ref = useRef<THREE.Points>(null);
  const positions = useMemo(() => {
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = 1.6 + Math.random() * 2.2;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      arr[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      arr[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta) * 0.55;
      arr[i * 3 + 2] = r * Math.cos(phi);
    }
    return arr;
  }, [count]);

  useFrame(({ clock }) => {
    if (ref.current) {
      ref.current.rotation.y = clock.elapsedTime * 0.05;
      const material = ref.current.material as THREE.PointsMaterial;
      material.opacity = 0.55 + Math.sin(clock.elapsedTime * 1.8) * 0.25;
    }
  });

  return (
    <points ref={ref}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial size={0.05} color="#00f0ff" transparent opacity={0.8} sizeAttenuation />
    </points>
  );
}

function ParallaxRig({ scrollProgress }: { scrollProgress: number }) {
  const { camera } = useThree();
  useFrame(({ pointer }) => {
    camera.position.x += (pointer.x * 0.9 - camera.position.x) * 0.04;
    camera.position.y += (pointer.y * 0.5 - camera.position.y) * 0.04;
    camera.position.z = 6.2 - scrollProgress * 1.4;
    camera.lookAt(0, 0, 0);
  });
  return null;
}

export default function TelemetryScene({ scrollProgress }: { scrollProgress: number }) {
  return (
    <Canvas
      camera={{ position: [0, 0, 6.2], fov: 42 }}
      dpr={[1, 1.6]}
      gl={{ antialias: true, alpha: true, powerPreference: "low-power" }}
      style={{ background: "transparent" }}
    >
      <ambientLight intensity={0.35} />
      <directionalLight position={[4, 6, 6]} intensity={1.4} color="#ffffff" />
      <pointLight position={[-5, -3, 2]} intensity={0.7} color="#3b82f6" />
      <pointLight position={[3, 2, -4]} intensity={0.5} color="#00f0ff" />

      <CoreNode />
      <Ring radius={1.9} tilt={[Math.PI / 2.4, 0.2, 0]} speed={0.1} color="#cbd5e1" opacity={0.7} />
      <Ring radius={2.5} tilt={[Math.PI / 1.9, -0.35, 0]} speed={-0.07} color="#3b82f6" opacity={0.55} />
      <Ring radius={3.1} tilt={[Math.PI / 2.8, 0.5, 0]} speed={0.045} color="#94a3b8" opacity={0.35} />
      <Pulses />
      <ParallaxRig scrollProgress={scrollProgress} />
    </Canvas>
  );
}
