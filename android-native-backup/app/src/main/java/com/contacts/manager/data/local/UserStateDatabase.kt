package com.contacts.manager.data.local

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.TypeConverters

@Database(
    entities = [
        ChangeRequestEntity::class,
        PendingMutationEntity::class,
        UserSessionEntity::class,
        AppUpdateStateEntity::class
    ],
    version = 1,
    exportSchema = false
)
@TypeConverters(Converters::class)
abstract class UserStateDatabase : RoomDatabase() {
    abstract fun userStateDao(): UserStateDao

    companion object {
        const val DB_NAME = "user_state.db"

        @Volatile
        private var INSTANCE: UserStateDatabase? = null

        fun getInstance(context: Context): UserStateDatabase {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    UserStateDatabase::class.java,
                    DB_NAME
                )
                    .build()
                    .also { INSTANCE = it }
            }
        }
    }
}
