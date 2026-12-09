import { Pipe, PipeTransform } from '@angular/core';
import { formatDate, formatPaise } from '../core/money';

@Pipe({ name: 'money' })
export class MoneyPipe implements PipeTransform {
  transform(paise: number | null | undefined): string {
    return formatPaise(paise ?? 0);
  }
}

@Pipe({ name: 'niceDate' })
export class NiceDatePipe implements PipeTransform {
  transform(iso: string | null | undefined): string {
    return iso ? formatDate(iso) : '';
  }
}
