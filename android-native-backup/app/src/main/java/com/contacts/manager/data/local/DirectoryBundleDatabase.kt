package com.contacts.manager.data.local

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.TypeConverters
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

@Database(
    entities = [
        ContactEntity::class,
        DistrictEntity::class,
        GeoLocationEntity::class
    ],
    version = 2,
    exportSchema = false
)
@TypeConverters(Converters::class)
abstract class DirectoryBundleDatabase : RoomDatabase() {
    abstract fun directoryDao(): DirectoryBundleDao

    companion object {
        const val DB_NAME = "directory_bundle.db"
        val swapLock = Any()

        val MIGRATION_1_2 = object : Migration(1, 2) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE contacts ADD COLUMN customFieldsJson TEXT NOT NULL DEFAULT '[]'")
            }
        }

        private val _reloadGeneration = MutableStateFlow(0L)
        val reloadGeneration: StateFlow<Long> = _reloadGeneration

        @Volatile
        private var INSTANCE: DirectoryBundleDatabase? = null

        fun getInstance(context: Context): DirectoryBundleDatabase {
            return INSTANCE ?: synchronized(swapLock) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    DirectoryBundleDatabase::class.java,
                    DB_NAME
                )
                    .addMigrations(MIGRATION_1_2)
                    .setJournalMode(JournalMode.TRUNCATE)
                    .build()
                    .also { INSTANCE = it }
            }
        }

        fun closeInstance() {
            synchronized(swapLock) {
                INSTANCE?.close()
                INSTANCE = null
            }
        }

        fun notifyBundleReloaded() {
            _reloadGeneration.value = _reloadGeneration.value + 1L
        }
    }
}
