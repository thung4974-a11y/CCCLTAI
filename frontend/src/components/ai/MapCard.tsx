import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';
import { MapPin, ExternalLink, AlertTriangle } from 'lucide-react';
import type { MapData } from './aiApi';

// Bundle Leaflet marker icons locally via Vite (ZERO CDN dependency)
const DEFAULT_ICON = L.icon({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});

interface Props {
  mapData: MapData;
}

export const MapCard: React.FC<Props> = ({ mapData }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const [tileFailed, setTileFailed] = useState(false);

  const hasUnverified = (mapData.points || []).some((p) => p.verified === false);

  useEffect(() => {
    if (!containerRef.current || !mapData?.points?.length) return;
    if (mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
    }
    setTileFailed(false);

    const map = L.map(containerRef.current, {
      scrollWheelZoom: false,
      attributionControl: true,
    });
    mapRef.current = map;

    let osmErrors = 0;
    let esriErrors = 0;
    let switchedToEsri = false;
    let disposed = false;

    const osmLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    });

    const esriLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 18,
      attribution: 'Tiles &copy; Esri &mdash; OpenStreetMap contributors',
    });

    esriLayer.on('tileerror', () => {
      if (disposed) return;
      esriErrors += 1;
      if (esriErrors >= 3) {
        disposed = true;
        try { map.remove(); } catch (_) {}
        mapRef.current = null;
        setTileFailed(true);
      }
    });

    osmLayer.on('tileerror', () => {
      if (disposed || switchedToEsri) return;
      osmErrors += 1;
      if (osmErrors >= 2) {
        switchedToEsri = true;
        try {
          map.removeLayer(osmLayer);
          esriLayer.addTo(map);
        } catch (_) {}
      }
    });

    osmLayer.addTo(map);

    const latLngs: L.LatLngExpression[] = [];
    for (const pt of mapData.points) {
      if (typeof pt.lat !== 'number' || typeof pt.lng !== 'number') continue;
      const ll: L.LatLngExpression = [pt.lat, pt.lng];
      latLngs.push(ll);
      const badge = pt.role === 'origin' ? 'Điểm đón' : 'Điểm đích';
      const marker = L.marker(ll, { icon: DEFAULT_ICON }).addTo(map);
      marker.bindPopup(`<strong>${badge}</strong><br/>${pt.label}`);
    }

    const isDrivingPolyline =
      mapData.routing_mode === 'driving' || (Array.isArray(mapData.polyline) && mapData.polyline.length > 2);

    if (mapData.polyline && mapData.polyline.length >= 2) {
      L.polyline(
        mapData.polyline,
        isDrivingPolyline
          ? { color: '#166534', weight: 4, opacity: 0.9 }
          : { color: '#166534', weight: 3, dashArray: '6 6', opacity: 0.85 }
      ).addTo(map);
    }

    if (mapData.polyline && mapData.polyline.length >= 2) {
      map.fitBounds(L.latLngBounds(mapData.polyline), { padding: [26, 26] });
    } else if (latLngs.length >= 2) {
      map.fitBounds(L.latLngBounds(latLngs), { padding: [26, 26] });
    } else if (latLngs.length === 1) {
      map.setView(latLngs[0], 11);
    }

    const timer = setTimeout(() => {
      if (!disposed) {
        try { map.invalidateSize(); } catch (_) {}
      }
    }, 120);

    return () => {
      disposed = true;
      clearTimeout(timer);
      if (mapRef.current) {
        try { mapRef.current.remove(); } catch (_) {}
        mapRef.current = null;
      }
    };
  }, [mapData]);

  return (
    <div className="mt-2 rounded-lg border border-emerald-200 bg-white overflow-hidden text-xs">
      <div className="px-2.5 py-2 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between gap-2">
        <div className="font-semibold text-emerald-900 flex items-center gap-1.5 min-w-0">
          <MapPin className="w-3.5 h-3.5 shrink-0 text-[#166534]" />
          <span className="truncate">{mapData.title}</span>
        </div>
        <span className="shrink-0 px-1.5 py-0.5 rounded bg-white border border-emerald-300 text-[10px] font-semibold text-emerald-800">
          {mapData.distance_label}
        </span>
      </div>

      {!tileFailed ? (
        <div ref={containerRef} className="w-full h-44 bg-slate-100 z-0" />
      ) : (
        <div className="p-2.5 bg-amber-50/70 border-b border-amber-200 text-[11px] text-amber-900 flex items-start gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
          <span>Không tải được ảnh nền bản đồ (offline hoặc bị chặn mạng). Vẫn hiển thị danh sách điểm và khoảng cách bên dưới.</span>
        </div>
      )}

      <div className="p-2.5 space-y-1.5 text-[11px] text-slate-700">
        {mapData.points.map((pt, idx) => (
          <div key={`${pt.id}-${idx}`} className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <span className="font-semibold text-slate-800">
                {pt.role === 'origin' ? 'Điểm đón:' : 'Điểm đích:'}
              </span>{' '}
              <span>{pt.label}</span>
              {pt.verified === false && (
                <span className="ml-1 text-[10px] text-amber-700 font-medium">[CHƯA XÁC MINH]</span>
              )}
            </div>
            <span className="shrink-0 font-mono text-[10px] text-slate-500">
              {pt.lat.toFixed(4)}, {pt.lng.toFixed(4)}
            </span>
          </div>
        ))}

        {hasUnverified && (
          <div className="text-[10px] text-amber-700 bg-amber-50 px-2 py-1 rounded border border-amber-200">
            Tọa độ tham khảo khu vực, chưa đối chiếu thực địa GPS.
          </div>
        )}

        <div className="pt-1.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[10px] text-slate-500">
            {mapData.source} · {mapData.attribution || '© OpenStreetMap contributors'}
          </span>
          {mapData.google_maps_url && (
            <a
              href={mapData.google_maps_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#166534] hover:bg-[#14532d] text-white text-[10px] font-semibold"
            >
              <span>Mở Google Maps</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      </div>
    </div>
  );
};
