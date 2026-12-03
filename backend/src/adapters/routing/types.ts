export type Transport = 'walk' | 'car' | 'public_transit';
export interface Point {
  lat: number;
  lng: number;
  parking?: boolean | null;
}
export interface RouteResult {
  minutes: number;
  distanceKm: number;
  estimated: boolean;
}
export interface RoutingProvider {
  name: string;
  route(from: Point, to: Point, mode: Transport): Promise<RouteResult>;
}
