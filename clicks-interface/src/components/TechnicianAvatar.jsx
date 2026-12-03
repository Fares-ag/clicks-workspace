import React from "react";
import { useGetTechnicianAvatarsQuery } from "../store/technicianApi";
import { technicianIdOf } from "../utils/technicianPhotos";

const PLACEHOLDER = "/icons/user.svg";
/** A screen that opens within this many seconds of the last look does not ask again. */
const ASK_AGAIN_AFTER_S = 300;

/**
 * A technician's photo address, or null.
 *
 * Lists, the map and job pages carry no photo (a photo is 140-320 KB and used
 * to ride on every row). All photos are fetched once and looked up by id here.
 * A photo that came with the technician itself (their own page) wins.
 */
export function useTechnicianPhoto(technician) {
  const own =
    technician && typeof technician === "object"
      ? technician.profilePicture || technician.profileImage || null
      : null;
  const id = technicianIdOf(technician);
  const { photo } = useGetTechnicianAvatarsQuery(undefined, {
    skip: !id,
    refetchOnMountOrArgChange: ASK_AGAIN_AFTER_S,
    selectFromResult: ({ data }) => ({ photo: (id && data?.[id]) || null }),
  });
  return own || photo;
}

/**
 * <img> of a technician. Without a photo it shows `fallback`: an image
 * address (the grey person by default) or anything else to draw instead.
 */
export default function TechnicianAvatar({
  technician,
  alt = "Technician",
  fallback = PLACEHOLDER,
  ...imgProps
}) {
  const photo = useTechnicianPhoto(technician);
  if (!photo && typeof fallback !== "string") return fallback;
  return <img src={photo || fallback} alt={alt} decoding="async" {...imgProps} />;
}
