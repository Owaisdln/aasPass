import { IsBoolean } from 'class-validator';

export class UpdateStoreOpenStatusDto {
  @IsBoolean()
  isOpen: boolean;
}
