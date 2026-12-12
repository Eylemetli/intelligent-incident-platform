
import {
    Controller,
    Post,
    Body,
    UseGuards,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { CreateUserDto } from './dto/create-user.dto';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';

@Controller('users')
export class UsersController {
    constructor(private readonly usersService: UsersService) { }

    @Post('register')
    @UseGuards(ThrottlerGuard)
    @Throttle({
        default: {
            limit: 5,
            ttl: 60_000,
        },
    })
    register(@Body() dto: CreateUserDto) {
        return this.usersService.create(dto);
    }
}
