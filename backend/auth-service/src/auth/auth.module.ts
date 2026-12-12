import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { UsersModule } from '../users/users.module';

@Module({
  imports: [
    UsersModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),

        // Token oluşturma ayarları
        signOptions: {
          expiresIn: Number(
            config.getOrThrow<string>('JWT_EXPIRES_IN_SECONDS'),
          ),
          algorithm: 'HS256',
        },

        // Yalnızca HS256 algoritmasıyla imzalanmış tokenları kabul et.
        verifyOptions: {
          algorithms: ['HS256'],
        },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService],
})
export class AuthModule { }