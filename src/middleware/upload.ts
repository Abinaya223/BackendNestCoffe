import multer from "multer";
import path from "path";

const allowedMimeTypes = [
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
];

const allowedExtensions = [".jpg", ".jpeg", ".png", ".webp", ".gif"];

export const upload = multer({
  storage: multer.memoryStorage(),

  limits: {
    fileSize: 5 * 1024 * 1024,
  },

  fileFilter: (_req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();

    const validMime = allowedMimeTypes.includes(file.mimetype);
    const validExtension = allowedExtensions.includes(extension);

    // Android terkadang mengirim MIME yang berbeda,
    // jadi cukup salah satu yang valid.
    if (validMime || validExtension) {
      return callback(null, true);
    }

    return callback(
      new Error("Format gambar harus JPG, JPEG, PNG, WEBP, atau GIF."),
    );
  },
});
