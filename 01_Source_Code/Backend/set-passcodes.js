// CivicSetu: generate passcodes for all 28 demo duty officers in Supabase.
// Run from backend folder: node set-passcodes.js
// Requires backend/.env with DATABASE_URL and migration 015 already applied.
// This replaces the previous passcodes for AMC-FO-D001 through AMC-FO-D028.
require('./set-officer-passcodes');
