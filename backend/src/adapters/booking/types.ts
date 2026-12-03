export type BookingScenario = 'available' | 'full' | 'fail';
export interface BookingSlot {
  time: string;
  available: boolean;
}
export interface Availability {
  available: boolean;
  slots: BookingSlot[];
  waitingTeams: number | null;
  estimatedWaitMinutes: number | null;
  isSimulated: boolean;
}
export interface BookingResult {
  status: 'confirmed' | 'waiting';
  externalBookingId: string;
  isSimulated: boolean;
}
export interface BookingProvider {
  name: string;
  availability(placeId: number, date: string, aroundMinute: number, partySize: number): Promise<Availability>;
  book(placeId: number, isoTime: string, partySize: number, joinWaitlist: boolean): Promise<BookingResult>;
  cancel(externalBookingId: string): Promise<void>;
  /** 예약 상태 확인. 외부에서 취소되었으면 false (변동 감지용) */
  isActive(externalBookingId: string): Promise<boolean>;
}
export class BookingUnavailableError extends Error {}
export class BookingFullError extends Error {}
