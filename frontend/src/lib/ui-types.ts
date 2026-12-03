export interface SelectOption {
  value: string | number;
  label: string;
  disabled?: boolean;
}
export interface RegionBar {
  regionCode: string;
  name: string;
  activePlaceCount: number;
  passed: boolean;
}
