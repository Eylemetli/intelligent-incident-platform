import { Injectable, PipeTransform } from '@nestjs/common';
import { assertEmptyClaimBody } from '../dto/remediations.dto';

@Injectable()
export class EmptyClaimBodyPipe implements PipeTransform {
    transform(value: unknown): unknown {
        assertEmptyClaimBody(value);
        return value;
    }
}
