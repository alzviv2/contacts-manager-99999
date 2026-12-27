package com.contacts.manager.data.local

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Transaction
import kotlinx.coroutines.flow.Flow

@Dao
interface UserStateDao {
    @Query("SELECT * FROM change_requests ORDER BY createdAt DESC")
    fun observeChangeRequests(): Flow<List<ChangeRequestEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertChangeRequest(req: ChangeRequestEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertChangeRequests(requests: List<ChangeRequestEntity>)

    @Query("DELETE FROM change_requests")
    suspend fun clearChangeRequests()

    @Transaction
    suspend fun replaceAllChangeRequests(requests: List<ChangeRequestEntity>) {
        clearChangeRequests()
        upsertChangeRequests(requests)
    }

    @Query("SELECT * FROM pending_mutations ORDER BY createdAt ASC")
    suspend fun getPendingMutations(): List<PendingMutationEntity>

    @Query("SELECT COUNT(*) FROM pending_mutations")
    fun observePendingMutationCount(): Flow<Int>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun enqueueMutation(mutation: PendingMutationEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertMutations(mutations: List<PendingMutationEntity>)

    @Query("DELETE FROM pending_mutations WHERE id = :id")
    suspend fun deleteMutation(id: String)

    @Query("UPDATE pending_mutations SET retryCount = retryCount + 1 WHERE id = :id")
    suspend fun incrementRetry(id: String)

    @Query("DELETE FROM pending_mutations")
    suspend fun clearMutations()

    @Query("SELECT * FROM user_session WHERE `key` = 'current_user' LIMIT 1")
    suspend fun getSession(): UserSessionEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun saveSession(session: UserSessionEntity)

    @Query("DELETE FROM user_session")
    suspend fun clearSession()

    @Query("SELECT * FROM app_update_state WHERE `key` = 'app_update' LIMIT 1")
    suspend fun getAppUpdateState(): AppUpdateStateEntity?

    @Query("SELECT * FROM app_update_state WHERE `key` = 'app_update' LIMIT 1")
    fun observeAppUpdateState(): Flow<AppUpdateStateEntity?>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun saveAppUpdateState(state: AppUpdateStateEntity)
}
