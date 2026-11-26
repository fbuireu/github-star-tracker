import { isRepositoryFullName, type RepositoryFullName } from "@domain/brands";
import * as z from "zod/mini";

export const RepositoryFullNameSchema = z.pipe(z.string(), z.custom<RepositoryFullName>(isRepositoryFullName));
