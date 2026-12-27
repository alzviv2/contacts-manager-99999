package com.contacts.manager.data.local

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Transaction
import kotlinx.coroutines.flow.Flow

@Dao
interface DirectoryBundleDao {
    @Query("SELECT * FROM contacts ORDER BY name ASC")
    fun observeAllContacts(): Flow<List<ContactEntity>>

    @Query("SELECT * FROM contacts")
    suspend fun getAllContactsOnce(): List<ContactEntity>

    @Query("SELECT COUNT(*) FROM contacts")
    suspend fun getContactCount(): Int

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertContact(contact: ContactEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertContacts(contacts: List<ContactEntity>)

    @Query("DELETE FROM contacts")
    suspend fun clearContacts()

    @Query("DELETE FROM contacts WHERE id = :id")
    suspend fun deleteContactById(id: String)

    @Transaction
    suspend fun replaceAllContacts(contacts: List<ContactEntity>) {
        clearContacts()
        upsertContacts(contacts)
    }

    @Query("SELECT * FROM districts ORDER BY name ASC")
    fun observeDistricts(): Flow<List<DistrictEntity>>

    @Query("SELECT * FROM districts")
    suspend fun getAllDistrictsOnce(): List<DistrictEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertDistricts(districts: List<DistrictEntity>)

    @Query("DELETE FROM districts")
    suspend fun clearDistricts()

    @Transaction
    suspend fun replaceAllDistricts(districts: List<DistrictEntity>) {
        clearDistricts()
        upsertDistricts(districts)
    }

    @Query("SELECT * FROM geo_locations ORDER BY name ASC")
    fun observeGeoLocations(): Flow<List<GeoLocationEntity>>

    @Query("SELECT * FROM geo_locations")
    suspend fun getAllGeoLocationsOnce(): List<GeoLocationEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertGeoLocations(nodes: List<GeoLocationEntity>)

    @Query("DELETE FROM geo_locations")
    suspend fun clearGeoLocations()

    @Transaction
    suspend fun replaceAllGeoLocations(nodes: List<GeoLocationEntity>) {
        clearGeoLocations()
        upsertGeoLocations(nodes)
    }
}
