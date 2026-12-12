import * as Joi from 'joi';

export const envValidationSchema = Joi.object({
    // Uygulama portu
    PORT: Joi.number().integer().min(1).max(65535).default(3001),

    // PostgreSQL bağlantı bilgileri
    DB_HOST: Joi.string().required(),
    DB_PORT: Joi.number().integer().min(1).max(65535).required(),
    DB_USERNAME: Joi.string().required(),
    DB_PASSWORD: Joi.string().required(),
    DB_DATABASE: Joi.string().required(),

    // JWT yapılandırması
    JWT_SECRET: Joi.string().min(32).required(),
    JWT_EXPIRES_IN_SECONDS: Joi.number().integer().positive().required(),
}).unknown(true).prefs({
    abortEarly: false,
});